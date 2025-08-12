package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/clientcmd"
	metricsv "k8s.io/metrics/pkg/client/clientset/versioned"

	"github.com/infocus7/scan/controller/internal/publisher"
	"github.com/infocus7/scan/controller/internal/watch"
)

func main() {
	log.Println("SCAN Controller starting")

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	srv := &http.Server{
		Addr:              ":8081",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	// kube client
	cfg, err := rest.InClusterConfig()
	if err != nil {
		// fallback to kubeconfig for local dev
		kubeconfig := clientcmd.RecommendedHomeFile
		if p := os.Getenv("KUBECONFIG"); p != "" {
			kubeconfig = p
		}
		cfg, err = clientcmd.BuildConfigFromFlags("", kubeconfig)
		if err != nil {
			log.Fatalf("failed to init kube config: %v", err)
		}
	}
	client, err := kubernetes.NewForConfig(cfg)
	if err != nil {
		log.Fatalf("failed to create kube client: %v", err)
	}
	mcli, _ := metricsv.NewForConfig(cfg)

	// nats publisher
	natsURL := os.Getenv("NATS_URL")
	if natsURL == "" {
		log.Fatalf("NATS_URL is required")
	}
	pub, err := publisher.New(natsURL)
	if err != nil {
		log.Fatalf("failed to init publisher: %v", err)
	}
	defer pub.Close()

	clusterId := os.Getenv("CLUSTER_ID")
	if clusterId == "" {
		clusterId = "default"
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Start RS resolver to map ReplicaSet -> Deployment
	rsr := watch.NewRSResolver()
	if err := rsr.StartReplicaSetInformer(ctx, client); err != nil {
		log.Fatalf("failed to start rs informer: %v", err)
	}

	podEvents := make(chan watch.PodEvent, 1024)
	if err := watch.StartPodInformer(ctx, client, func(e watch.PodEvent) { podEvents <- e }); err != nil {
		log.Fatalf("failed to start pod informer: %v", err)
	}

	depEvents := make(chan watch.DeployEvent, 512)
	if err := watch.StartDeploymentInformer(ctx, client, func(e watch.DeployEvent) { depEvents <- e }); err != nil {
		log.Fatalf("failed to start deployment informer: %v", err)
	}

	go watch.BatchAndFlush(ctx, podEvents, 50*time.Millisecond, 256, func(ops []interface{}) {
		// rewrite owner ReplicaSet to Deployment when possible
		for i, v := range ops {
			if m, ok := v.(map[string]interface{}); ok {
				if o, ok := m["owner"].(map[string]string); ok {
					kind := o["kind"]
					uid := o["uid"]
					nk, nu := rsr.Resolve(kind, uid)
					if nk != kind {
						m["owner"] = map[string]string{"kind": nk, "uid": nu}
						ops[i] = m
					}
				}
				// attach best-effort actual pod metrics
				if mcli != nil && m["kind"] == "Pod" && m["op"] != "delete" {
					ns, _ := m["ns"].(string)
					name, _ := m["name"].(string)
					if ns != "" && name != "" {
						if pm, err := mcli.MetricsV1beta1().PodMetricses(ns).Get(ctx, name, metav1.GetOptions{}); err == nil {
							var cpu, mem int64
							byName := map[string]struct{ cpu, mem int64 }{}
							for _, c := range pm.Containers {
								cu := c.Usage.Cpu().MilliValue()
								mu := c.Usage.Memory().Value() / (1024 * 1024)
								cpu += cu
								mem += mu
								byName[c.Name] = struct{ cpu, mem int64 }{cpu: cu, mem: mu}
							}
							m["metrics"] = map[string]interface{}{"cpu_m": cpu, "mem_mb": mem}
							// attach per-container used
							if arr, ok := m["containers"].([]interface{}); ok {
								for i := range arr {
									if cm, ok := arr[i].(map[string]interface{}); ok {
										if n, _ := cm["name"].(string); n != "" {
											if u, ok2 := byName[n]; ok2 {
												cm["cpu_m_used"], cm["mem_mb_used"] = u.cpu, u.mem
												arr[i] = cm
											}
										}
									}
								}
								m["containers"] = arr
							}
						}
					}
				}
			}
		}
		if err := pub.PublishDelta(clusterId, ops); err != nil {
			log.Printf("publish error: %v", err)
		}
	})
	go watch.BatchAndFlushDeploy(ctx, depEvents, 100*time.Millisecond, 128, func(ops []interface{}) {
		if err := pub.PublishDelta(clusterId, ops); err != nil {
			log.Printf("publish error: %v", err)
		}
	})

	// Wait for termination signals
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("SCAN Controller shutting down...")

	ctx2, cancel2 := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel2()
	_ = srv.Shutdown(ctx2)
}
