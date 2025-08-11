package ws

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/gorilla/websocket"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/tools/clientcmd"
)

// BuildKubeClient returns a kubernetes.Interface either from in-cluster config or kubeconfig.
func BuildKubeClient() (kubernetes.Interface, error) {
	// in-cluster first
	if cfg, err := rest.InClusterConfig(); err == nil {
		return kubernetes.NewForConfig(cfg)
	}
	// fallback to kubeconfig
	if cfg, err := clientcmd.NewNonInteractiveDeferredLoadingClientConfig(
		&clientcmd.ClientConfigLoadingRules{}, &clientcmd.ConfigOverrides{},
	).ClientConfig(); err == nil {
		return kubernetes.NewForConfig(cfg)
	} else {
		return nil, err
	}
}

// StreamPodLogs upgrades to a websocket and streams logs for the given container.
func StreamPodLogs(w http.ResponseWriter, r *http.Request, upgrader websocket.Upgrader, kube kubernetes.Interface) {
	ns := r.URL.Query().Get("ns")
	pod := r.URL.Query().Get("pod")
	container := r.URL.Query().Get("container")
	if ns == "" || pod == "" || container == "" {
		http.Error(w, "missing ns/pod/container", http.StatusBadRequest)
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	// Close if client closes
	conn.SetCloseHandler(func(code int, text string) error { cancel(); return nil })

	// Tail a small number of lines for initial context
	var tail int64 = 200
	req := kube.CoreV1().Pods(ns).GetLogs(pod, &corev1.PodLogOptions{
		Container:  container,
		Follow:     true,
		Timestamps: false,
		TailLines:  &tail,
	})
	stream, err := req.Stream(ctx)
	if err != nil {
		// try to send an error then close
		_ = conn.WriteMessage(websocket.TextMessage, []byte(fmt.Sprintf("log stream error: %v", err)))
		return
	}
	defer stream.Close()

	// Periodic ping to keep connection healthy
	go func() {
		ticker := time.NewTicker(20 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				_ = conn.WriteControl(websocket.PingMessage, []byte("ping"), time.Now().Add(5*time.Second))
			}
		}
	}()

	buf := make([]byte, 32*1024)
	for {
		n, readErr := stream.Read(buf)
		if n > 0 {
			if err := conn.WriteMessage(websocket.TextMessage, buf[:n]); err != nil {
				return
			}
		}
		if readErr != nil {
			if readErr == io.EOF {
				return
			}
			// return on any read error (e.g., container terminated)
			return
		}
	}
}

// Optionally: small helper to ensure pod exists (not strictly required here)
func podExists(ctx context.Context, kube kubernetes.Interface, ns, name string) bool {
	_, err := kube.CoreV1().Pods(ns).Get(ctx, name, metav1.GetOptions{})
	return err == nil
}
