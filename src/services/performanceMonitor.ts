export interface PerformanceMetric {
  name: string;
  startedAt: number;
  duration?: number;
  success?: boolean;
}

const metrics: PerformanceMetric[] = [];

export const performanceMonitor = {
  start(name: string) {
    const metric: PerformanceMetric = { name, startedAt: Date.now() };
    metrics.push(metric);
    return (success = true) => {
      metric.duration = Date.now() - metric.startedAt;
      metric.success = success;
    };
  },
  getMetrics() {
    return metrics.map(metric => ({ ...metric }));
  },
  clear() {
    metrics.length = 0;
  },
};
