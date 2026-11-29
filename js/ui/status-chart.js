// Doughnut chart of document statuses. Loaded on demand, so the dashboard still works if the CDN is unreachable.

const CHART_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.6.1/dist/chart.umd.js';
const KEYS = ['expired', 'due', 'valid', 'none'];
const LABELS = { expired: 'Expired', due: 'Due soon', valid: 'Valid', none: 'No expiry' };

let loading = null;

// The UMD build sets window.Chart. A bare ES module import would fail here,
// because Chart.js depends on a package name the browser cannot resolve.
function loadChartLibrary() {
  if (window.Chart) return Promise.resolve(window.Chart);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = CHART_URL;
      script.async = true;
      script.onload = () => {
        try {
          const { Chart, DoughnutController, ArcElement, Tooltip, Legend } = window.Chart;
          Chart.register(DoughnutController, ArcElement, Tooltip, Legend);
          resolve(Chart);
        } catch (error) {
          loading = null;
          reject(error);
        }
      };
      script.onerror = () => {
        loading = null;
        reject(new Error('Chart.js could not be loaded.'));
      };
      document.head.append(script);
    });
  }
  return loading;
}

// Reads the status colours from the theme tokens, so the chart follows light and dark mode.
function palette() {
  const styles = getComputedStyle(document.documentElement);
  return KEYS.map((key) => styles.getPropertyValue(`--status-${key}`).trim());
}

export async function createStatusChart(canvas, counts) {
  const Chart = await loadChartLibrary();

  const chart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: KEYS.map((key) => LABELS[key]),
      datasets: [{
        data: KEYS.map((key) => counts[key]),
        backgroundColor: palette(),
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      animation: false,
      plugins: {
        legend: { display: false },
      },
    },
  });

  return {
    destroy() {
      chart.destroy();
    },
    refreshColors() {
      chart.data.datasets[0].backgroundColor = palette();
      chart.update('none');
    },
  };
}
