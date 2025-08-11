package metrics

import (
	"context"
	"time"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	metricsv "k8s.io/metrics/pkg/client/clientset/versioned"
)

type PodMetrics struct {
	CPUm        int64
	MemMB       int64
	ByContainer map[string]struct {
		CPUm  int64
		MemMB int64
	}
}

type Provider struct {
	cli *metricsv.Clientset
}

func NewProvider(cli *metricsv.Clientset) *Provider { return &Provider{cli: cli} }

func (p *Provider) GetPod(ctx context.Context, ns, name string, spec *corev1.PodSpec) (*PodMetrics, error) {
	pm, err := p.cli.MetricsV1beta1().PodMetricses(ns).Get(ctx, name, metav1.GetOptions{})
	if err != nil {
		return nil, err
	}
	res := &PodMetrics{ByContainer: map[string]struct {
		CPUm  int64
		MemMB int64
	}{}}
	var cpu, mem int64
	for _, c := range pm.Containers {
		mc := c.Usage
		cm := mc.Cpu().MilliValue()
		mm := mc.Memory().Value() / (1024 * 1024)
		res.ByContainer[c.Name] = struct {
			CPUm  int64
			MemMB int64
		}{CPUm: cm, MemMB: mm}
		cpu += cm
		mem += mm
	}
	res.CPUm, res.MemMB = cpu, mem
	return res, nil
}

func (p *Provider) TryGetPod(ctx context.Context, ns, name string, spec *corev1.PodSpec) *PodMetrics {
	ctx2, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	m, _ := p.GetPod(ctx2, ns, name, spec)
	return m
}
