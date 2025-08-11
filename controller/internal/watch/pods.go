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
	Containers []string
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
	containers := make([]string, 0, len(pod.Spec.Containers))
	for _, c := range pod.Spec.Containers {
		containers = append(containers, c.Name)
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
				m["containers"] = e.Containers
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
