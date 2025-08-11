package watch

import (
	"context"
	"fmt"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/fields"
	"k8s.io/apimachinery/pkg/util/runtime"
	"k8s.io/client-go/informers"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/tools/cache"
)

type DeployEvent struct {
	Op   string
	Kind string
	UID  string
	RV   string
	NS   string
	Name string
}

func StartDeploymentInformer(ctx context.Context, client kubernetes.Interface, onEvent func(DeployEvent)) error {
	runtime.Must(nil)
	factory := informers.NewSharedInformerFactoryWithOptions(client, 0,
		informers.WithTweakListOptions(func(opts *metav1.ListOptions) {
			opts.FieldSelector = fields.Everything().String()
		}))
	informer := factory.Apps().V1().Deployments().Informer()

	informer.AddEventHandler(cache.ResourceEventHandlerFuncs{
		AddFunc: func(obj interface{}) {
			if d, ok := obj.(*appsv1.Deployment); ok {
				onEvent(toDeployEvent("upsert", d))
			}
		},
		UpdateFunc: func(_, newObj interface{}) {
			if d, ok := newObj.(*appsv1.Deployment); ok {
				onEvent(toDeployEvent("upsert", d))
			}
		},
		DeleteFunc: func(obj interface{}) {
			switch o := obj.(type) {
			case *appsv1.Deployment:
				onEvent(toDeployEvent("delete", o))
			case cache.DeletedFinalStateUnknown:
				if d, ok := o.Obj.(*appsv1.Deployment); ok {
					onEvent(toDeployEvent("delete", d))
				}
			default:
				fmt.Printf("unknown delete obj: %T\n", obj)
			}
		},
	})

	go factory.Start(ctx.Done())
	if !cache.WaitForCacheSync(ctx.Done(), informer.HasSynced) {
		return fmt.Errorf("deployment informer cache sync failed")
	}
	return nil
}

func toDeployEvent(op string, d *appsv1.Deployment) DeployEvent {
	return DeployEvent{
		Op:   op,
		Kind: "Deployment",
		UID:  string(d.UID),
		RV:   d.ResourceVersion,
		NS:   d.Namespace,
		Name: d.Name,
	}
}

func BatchAndFlushDeploy(ctx context.Context, in <-chan DeployEvent, flushEvery time.Duration, max int, emit func([]interface{})) {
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
			buf = append(buf, map[string]any{
				"op": e.Op, "kind": e.Kind, "uid": e.UID, "rv": e.RV, "ns": e.NS, "name": e.Name,
			})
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
