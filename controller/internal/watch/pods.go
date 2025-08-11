package watch

import (
	"context"
	"fmt"
	"time"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/fields"
	"k8s.io/apimachinery/pkg/util/runtime"
	"k8s.io/client-go/informers"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/tools/cache"
)

type PodEvent struct {
	Op         string
	Kind       string
	UID        string
	RV         string
	NS         string
	Name       string
	Phase      string
	OwnerKind  string
	OwnerUID   string
	NodeName   string
	Containers []ContainerInfo
}

type ContainerInfo struct {
	Name        string
	Image       string
	CpuReqMilli int64
	CpuLimMilli int64
	MemReqMB    int64
	MemLimMB    int64
}

func StartPodInformer(ctx context.Context, client kubernetes.Interface, onEvent func(PodEvent)) error {
	runtime.Must(nil)
	factory := informers.NewSharedInformerFactoryWithOptions(client, 0,
		informers.WithTweakListOptions(func(opts *metav1.ListOptions) {
			opts.FieldSelector = fields.Everything().String()
		}))
	informer := factory.Core().V1().Pods().Informer()

	informer.AddEventHandler(cache.ResourceEventHandlerFuncs{
		AddFunc: func(obj interface{}) {
			if pod, ok := obj.(*corev1.Pod); ok {
				onEvent(toEvent("upsert", pod))
			}
		},
		UpdateFunc: func(oldObj, newObj interface{}) {
			if pod, ok := newObj.(*corev1.Pod); ok {
				onEvent(toEvent("upsert", pod))
			}
		},
		DeleteFunc: func(obj interface{}) {
			switch o := obj.(type) {
			case *corev1.Pod:
				onEvent(toEvent("delete", o))
			case cache.DeletedFinalStateUnknown:
				if p, ok := o.Obj.(*corev1.Pod); ok {
					onEvent(toEvent("delete", p))
				}
			default:
				fmt.Printf("unknown delete obj: %T\n", obj)
			}
		},
	})

	go factory.Start(ctx.Done())
	if !cache.WaitForCacheSync(ctx.Done(), informer.HasSynced) {
		return fmt.Errorf("pod informer cache sync failed")
	}
	return nil
}

func toEvent(op string, pod *corev1.Pod) PodEvent {
	phase := string(pod.Status.Phase)
	ownerKind := ""
	ownerUID := ""
	if len(pod.OwnerReferences) > 0 {
		ref := pod.OwnerReferences[0]
		ownerKind = ref.Kind
		ownerUID = string(ref.UID)
	}
	containers := make([]ContainerInfo, 0, len(pod.Spec.Containers))
	for _, c := range pod.Spec.Containers {
		ci := ContainerInfo{Name: c.Name, Image: c.Image}
		if q, ok := c.Resources.Requests[corev1.ResourceCPU]; ok {
			ci.CpuReqMilli = q.MilliValue()
		}
		if q, ok := c.Resources.Limits[corev1.ResourceCPU]; ok {
			ci.CpuLimMilli = q.MilliValue()
		}
		if q, ok := c.Resources.Requests[corev1.ResourceMemory]; ok {
			ci.MemReqMB = q.Value() / (1024 * 1024)
		}
		if q, ok := c.Resources.Limits[corev1.ResourceMemory]; ok {
			ci.MemLimMB = q.Value() / (1024 * 1024)
		}
		containers = append(containers, ci)
	}
	return PodEvent{
		Op:         op,
		Kind:       "Pod",
		UID:        string(pod.UID),
		RV:         pod.ResourceVersion,
		NS:         pod.Namespace,
		Name:       pod.Name,
		Phase:      phase,
		OwnerKind:  ownerKind,
		OwnerUID:   ownerUID,
		NodeName:   pod.Spec.NodeName,
		Containers: containers,
	}
}

func BatchAndFlush(ctx context.Context, in <-chan PodEvent, flushEvery time.Duration, max int, emit func([]interface{})) {
	var buf []interface{}
	ticker := time.NewTicker(flushEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			if len(buf) > 0 {
				emit(buf)
			}
			return
		case e := <-in:
			m := map[string]interface{}{
				"op":    e.Op,
				"kind":  e.Kind,
				"uid":   e.UID,
				"rv":    e.RV,
				"ns":    e.NS,
				"name":  e.Name,
				"phase": e.Phase,
			}
			if e.OwnerUID != "" {
				m["owner"] = map[string]string{"kind": e.OwnerKind, "uid": e.OwnerUID}
			}
			if e.NodeName != "" {
				m["nodeName"] = e.NodeName
			}
			if len(e.Containers) > 0 {
				// materialize container resources and aggregate into metrics
				var cpuReq, cpuLim, memReq, memLim int64
				out := make([]map[string]interface{}, 0, len(e.Containers))
				for _, c := range e.Containers {
					cpuReq += c.CpuReqMilli
					cpuLim += c.CpuLimMilli
					memReq += c.MemReqMB
					memLim += c.MemLimMB
					out = append(out, map[string]interface{}{
						"name": c.Name, "image": c.Image,
						"cpu_m_req": c.CpuReqMilli, "cpu_m_lim": c.CpuLimMilli,
						"mem_mb_req": c.MemReqMB, "mem_mb_lim": c.MemLimMB,
					})
				}
				m["containers"] = out
				mm, _ := m["metrics"].(map[string]interface{})
				if mm == nil {
					mm = map[string]interface{}{}
				}
				mm["cpu_m_req"], mm["cpu_m_lim"], mm["mem_mb_req"], mm["mem_mb_lim"] = cpuReq, cpuLim, memReq, memLim
				m["metrics"] = mm
			}
			buf = append(buf, m)
			if len(buf) >= max {
				emit(buf)
				buf = nil
			}
		case <-ticker.C:
			if len(buf) > 0 {
				emit(buf)
				buf = nil
			}
		}
	}
}
