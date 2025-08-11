package watch

import (
	"context"
	"sync"

	appsv1 "k8s.io/api/apps/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/fields"
	"k8s.io/apimachinery/pkg/util/runtime"
	"k8s.io/client-go/informers"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/tools/cache"
)

type RSResolver struct {
	mu sync.RWMutex
	// map[replicaSetUID]deploymentUID
	rsToDeploy map[string]string
}

func NewRSResolver() *RSResolver {
	return &RSResolver{rsToDeploy: make(map[string]string)}
}

func (r *RSResolver) Resolve(kind, uid string) (string, string) {
	if kind != "ReplicaSet" {
		return kind, uid
	}
	r.mu.RLock()
	dep, ok := r.rsToDeploy[uid]
	r.mu.RUnlock()
	if ok {
		return "Deployment", dep
	}
	return kind, uid
}

func (r *RSResolver) StartReplicaSetInformer(ctx context.Context, client kubernetes.Interface) error {
	runtime.Must(nil)
	factory := informers.NewSharedInformerFactoryWithOptions(client, 0,
		informers.WithTweakListOptions(func(opts *metav1.ListOptions) {
			opts.FieldSelector = fields.Everything().String()
		}))
	informer := factory.Apps().V1().ReplicaSets().Informer()

	informer.AddEventHandler(cache.ResourceEventHandlerFuncs{
		AddFunc: func(obj interface{}) {
			if rs, ok := obj.(*appsv1.ReplicaSet); ok {
				r.capture(rs)
			}
		},
		UpdateFunc: func(_, newObj interface{}) {
			if rs, ok := newObj.(*appsv1.ReplicaSet); ok {
				r.capture(rs)
			}
		},
		DeleteFunc: func(obj interface{}) {
			switch o := obj.(type) {
			case *appsv1.ReplicaSet:
				r.mu.Lock()
				delete(r.rsToDeploy, string(o.UID))
				r.mu.Unlock()
			case cache.DeletedFinalStateUnknown:
				if rs, ok := o.Obj.(*appsv1.ReplicaSet); ok {
					r.mu.Lock()
					delete(r.rsToDeploy, string(rs.UID))
					r.mu.Unlock()
				}
			}
		},
	})

	go factory.Start(ctx.Done())
	if !cache.WaitForCacheSync(ctx.Done(), informer.HasSynced) {
		return context.Canceled
	}
	return nil
}

func (r *RSResolver) capture(rs *appsv1.ReplicaSet) {
	if len(rs.OwnerReferences) == 0 {
		return
	}
	for _, o := range rs.OwnerReferences {
		if o.Kind == "Deployment" {
			r.mu.Lock()
			r.rsToDeploy[string(rs.UID)] = string(o.UID)
			r.mu.Unlock()
			return
		}
	}
}
