const formatNumber = (value) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value));
};

const setText = (id, value) => {
  document.getElementById(id).textContent = value;
};

const showNotice = (message) => {
  const notice = document.getElementById("notice");
  notice.textContent = message;
  notice.classList.add("visible");
};

let effectivenessModel = null;
let employeeHistoryChart = null;
let employeeHistoryRequestId = 0;
let incomeHistoryChart = null;

const chartBase = {
  responsive: true,
  maintainAspectRatio: false,
  interaction: { intersect: false, mode: "index" },
  plugins: {
    legend: { labels: { color: "#a9b5c6", usePointStyle: true, boxWidth: 7, font: { size: 10 } } },
    tooltip: { backgroundColor: "#172334", borderColor: "#304157", borderWidth: 1, titleColor: "#edf2f8", bodyColor: "#b9c5d5", padding: 10 },
  },
  scales: {
    x: { grid: { color: "#202d3f" }, ticks: { color: "#8290a5", maxTicksLimit: 8, font: { size: 9 } } },
    y: { grid: { color: "#202d3f" }, ticks: { color: "#8290a5", font: { size: 9 } }, border: { display: false } },
  },
};

function makeLineChart(id, labels, datasets, extraOptions = {}) {
  const scales = { ...chartBase.scales, ...(extraOptions.scales ?? {}) };
  return new Chart(document.getElementById(id), {
    type: "line",
    data: { labels, datasets: datasets.map((dataset) => ({
      ...dataset,
      borderWidth: 2,
      pointRadius: 2,
      pointHoverRadius: 4,
      tension: 0.3,
      spanGaps: true,
      fill: dataset.fill ?? false,
    })) },
    options: { ...chartBase, ...extraOptions, scales },
  });
}

function renderAnalysis(analysis) {
  const addictionSales = analysis.addictionSales;
  const correlation = addictionSales.correlation;
  setText("addiction-correlation", correlation === null ? "Not enough data" : `r = ${correlation.toFixed(2)}`);
  setText("addiction-status", addictionSales.reason ?? `${addictionSales.days} days included in the company-level comparison.`);
  new Chart(document.getElementById("addiction-sales-chart"), {
    type: "scatter",
    data: { datasets: [{
      label: "Daily observations",
      data: addictionSales.points.map((point) => ({
        x: point.meanAddiction,
        y: point.totalSales,
        day: point.day,
      })),
      backgroundColor: "#8295ff",
      borderColor: "#8295ff",
      pointRadius: 5,
    }] },
    options: {
      ...chartBase,
      interaction: { intersect: true, mode: "nearest" },
      plugins: {
        ...chartBase.plugins,
        tooltip: { ...chartBase.plugins.tooltip, callbacks: { label: (context) => `${context.raw.day}: addiction ${Number(context.raw.x).toFixed(2)}, sales ${formatNumber(context.raw.y)}` } },
      },
      scales: {
        x: { ...chartBase.scales.x, title: { display: true, text: "Average addiction", color: "#8290a5", font: { size: 9 } } },
        y: { ...chartBase.scales.y, title: { display: true, text: "Sales", color: "#8290a5", font: { size: 9 } } },
      },
    },
  });

  effectivenessModel = analysis.effectiveness;
  setText(
    "effectiveness-observations",
    effectivenessModel.ready ? `${effectivenessModel.observations} observations` : "Model not ready",
  );
  setText("effectiveness-status", effectivenessModel.ready
    ? `Historical fit · R² ${effectivenessModel.rSquared === null ? "n/a" : effectivenessModel.rSquared.toFixed(2)}.`
    : effectivenessModel.reason);
  document.getElementById("estimate-button").disabled = !effectivenessModel.ready;

  const advertising = analysis.advertising;
  setText(
    "advertising-optimum",
    advertising.ready ? formatNumber(advertising.estimatedOptimum) : "Model not ready",
  );
  setText(
    "advertising-status",
    advertising.ready
      ? `${advertising.observations} days fitted. Observed spend range: ${advertising.observedRange.map(formatNumber).join(" – ")}.`
      : advertising.reason,
  );
}

function renderIncomeHistory(incomeChart) {
  const points = incomeChart.points;
  const range = document.getElementById("income-history-range");
  const status = document.getElementById("income-history-status");
  if (!points.length) {
    range.textContent = "NO DATA";
    status.textContent = "The backfill completed, but Torn returned no income chart points.";
    return;
  }
  range.textContent = `${points.length} POINTS`;
  const fetchedAt = incomeChart.latestBackfill?.fetchedAt;
  status.textContent = fetchedAt
    ? `Imported ${new Date(fetchedAt).toLocaleString()}. Torn reports ${formatNumber(incomeChart.latestBackfill.totalIncome)} total income across the returned history.`
    : `${points.length} historical points available.`;
  if (incomeHistoryChart) incomeHistoryChart.destroy();
  incomeHistoryChart = makeLineChart(
    "income-history-chart",
    points.map((point) => point.day),
    [{
      label: "Torn income",
      data: points.map((point) => point.income),
      borderColor: "#65e2bd",
      backgroundColor: "#65e2bd22",
      fill: true,
    }],
  );
}

function renderEmployees(employees) {
  setText("metric-employees", String(employees.length));
  setText("team-count", `${employees.length} employee${employees.length === 1 ? "" : "s"}`);
  const tbody = document.getElementById("employee-rows");
  if (!employees.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No employee records were returned.</td></tr>';
  } else {
    tbody.innerHTML = employees.map((employee) => {
      const mie = [employee.manualLabor, employee.intelligence, employee.endurance].map(formatNumber).join(" / ");
      const boosts = [
        ["Manager", employee.boosts?.manager],
        ["Director", employee.boosts?.director],
        ["Book", employee.boosts?.book],
      ]
        .filter(([, value]) => value !== null && value !== undefined)
        .map(([label, value]) => `${label} ${Number(value) > 0 ? "+" : ""}${formatNumber(value)}`)
        .join(" · ") || "—";
      const addictionAlert = employee.addictionAlert === true;
      const inactivityAlert = employee.inactiveWithin7Days === true;
      const flags = [
        addictionAlert ? '<span class="employee-flag">ADDICTION &lt; -10</span>' : "",
        inactivityAlert ? '<span class="employee-flag inactive">INACTIVE · 7D</span>' : "",
      ].filter(Boolean).join("");
      return `<tr class="${flags ? "employee-alert-row" : ""}">
        <td>
          <button class="employee-link" type="button" data-employee-id="${escapeHtml(employee.id)}" data-employee-name="${escapeHtml(employee.name)}" aria-label="View daily history for ${escapeHtml(employee.name)}">${escapeHtml(employee.name)}</button>
          ${flags ? `<div class="employee-flags">${flags}</div>` : ""}
        </td>
        <td><span class="role-chip">${escapeHtml(employee.role ?? "—")}</span></td>
        <td class="mono">${escapeHtml(mie)}</td>
        <td class="mono">${escapeHtml(formatNumber(employee.drugAddiction))}</td>
        <td class="mono">${escapeHtml(formatNumber(employee.effectiveness))}</td>
        <td><div class="boost-list" title="${escapeHtml(boosts)}">${escapeHtml(boosts)}</div></td>
      </tr>`;
    }).join("");
  }

  const points = employees
    .filter((employee) => employee.drugAddiction !== null && employee.effectiveness !== null)
    .map((employee) => ({
      x: Number(employee.drugAddiction),
      y: Number(employee.effectiveness),
      name: employee.name,
    }));
  new Chart(document.getElementById("employee-chart"), {
    type: "scatter",
    data: { datasets: [{
      label: "Employees",
      data: points,
      backgroundColor: "#65e2bd",
      borderColor: "#65e2bd",
      pointRadius: 6,
      pointHoverRadius: 8,
    }] },
    options: {
      ...chartBase,
      interaction: { intersect: true, mode: "nearest" },
      plugins: {
        ...chartBase.plugins,
        tooltip: { ...chartBase.plugins.tooltip, callbacks: { label: (context) => `${context.raw.name}: addiction ${context.raw.x}, effectiveness ${context.raw.y}` } },
      },
      scales: {
        x: { ...chartBase.scales.x, title: { display: true, text: "Drug addiction", color: "#8290a5", font: { size: 9 } } },
        y: { ...chartBase.scales.y, title: { display: true, text: "Effectiveness", color: "#8290a5", font: { size: 9 } } },
      },
    },
  });
}

function clearEmployeeHistoryChart() {
  if (employeeHistoryChart) {
    employeeHistoryChart.destroy();
    employeeHistoryChart = null;
  }
}

function renderEmployeeHistory(history) {
  clearEmployeeHistoryChart();
  const hasValues = history.some((entry) =>
    [entry.manualLabor, entry.intelligence, entry.endurance, entry.drugAddiction, entry.effectiveness]
      .some((value) => value !== null && value !== undefined),
  );
  setText(
    "employee-history-status",
    hasValues
      ? "Daily values collected at 19:00 UTC. Missing API values are left blank."
      : "No daily stats, addiction, or effectiveness values were returned for this employee.",
  );
  employeeHistoryChart = new Chart(document.getElementById("employee-history-chart"), {
    type: "line",
    data: {
      labels: history.map((entry) => entry.day),
      datasets: [
        { label: "Manual labor", data: history.map((entry) => entry.manualLabor), borderColor: "#65e2bd", yAxisID: "stats" },
        { label: "Intelligence", data: history.map((entry) => entry.intelligence), borderColor: "#8295ff", yAxisID: "stats" },
        { label: "Endurance", data: history.map((entry) => entry.endurance), borderColor: "#f0bc72", yAxisID: "stats" },
        { label: "Addiction", data: history.map((entry) => entry.drugAddiction), borderColor: "#ed8d9a", yAxisID: "employee" },
        { label: "Effectiveness", data: history.map((entry) => entry.effectiveness), borderColor: "#c29cff", yAxisID: "employee" },
      ].map((dataset) => ({
        ...dataset,
        borderWidth: 2,
        pointRadius: 2,
        pointHoverRadius: 4,
        tension: 0.25,
        spanGaps: false,
        fill: false,
      })),
    },
    options: {
      ...chartBase,
      scales: {
        stats: {
          ...chartBase.scales.y,
          type: "linear",
          axis: "y",
          title: { display: true, text: "M / I / E stats", color: "#8290a5", font: { size: 9 } },
        },
        employee: {
          ...chartBase.scales.y,
          type: "linear",
          axis: "y",
          position: "right",
          grid: { drawOnChartArea: false, color: "#202d3f" },
          title: { display: true, text: "Addiction / effectiveness", color: "#8290a5", font: { size: 9 } },
        },
        x: { ...chartBase.scales.x },
      },
    },
  });
}

async function loadEmployeeHistory(employeeId, employeeName) {
  const requestId = ++employeeHistoryRequestId;
  const panel = document.getElementById("employee-history-panel");
  panel.hidden = false;
  clearEmployeeHistoryChart();
  setText("employee-history-heading", `${employeeName} · Daily history`);
  setText("employee-history-status", "Loading daily employee history…");

  try {
    const response = await fetch(`/api/employees/${encodeURIComponent(employeeId)}/history`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `History request failed (${response.status}).`);
    if (requestId !== employeeHistoryRequestId) return;
    renderEmployeeHistory(payload.history);
  } catch (error) {
    if (requestId !== employeeHistoryRequestId) return;
    setText(
      "employee-history-status",
      error instanceof Error ? error.message : "Could not load employee history.",
    );
  }
}

function closeEmployeeHistory() {
  employeeHistoryRequestId++;
  clearEmployeeHistoryChart();
  document.getElementById("employee-history-panel").hidden = true;
}

function renderStockItems(items) {
  const tbody = document.getElementById("stock-rows");
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No product stock returned. Check the stock selection and director access.</td></tr>';
    return;
  }
  tbody.innerHTML = items.map((item) => `<tr>
    <td>${escapeHtml(item.name)}</td>
    <td class="mono">${escapeHtml(formatNumber(item.price))}</td>
    <td class="mono">${escapeHtml(formatNumber(item.inStock))}</td>
    <td class="mono">${escapeHtml(formatNumber(item.soldAmount))}</td>
    <td class="mono">${escapeHtml(formatNumber(item.soldWorth))}</td>
  </tr>`).join("");
}

function renderEvents(events) {
  const container = document.getElementById("events-list");
  if (!events.length) {
    container.innerHTML = '<p class="muted">No employee changes recorded yet.</p>';
    return;
  }
  container.innerHTML = events.map((event) => {
    const left = event.eventType === "left";
    const label = event.eventType === "first_observed" ? "first observed" : left ? "left the company" : "joined the company";
    const mark = left ? "−" : "+";
    const date = new Date(event.observedAt).toLocaleDateString();
    return `<div class="event-item">
      <span class="event-mark ${left ? "left" : ""}">${mark}</span>
      <span class="event-detail"><strong>${escapeHtml(event.employeeName)}</strong> ${label}</span>
      <span class="event-time">${escapeHtml(date)}</span>
    </div>`;
  }).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

async function loadReport() {
  try {
    const response = await fetch("/api/report");
    if (!response.ok) throw new Error(`Report request failed (${response.status}).`);
    const report = await response.json();
    const snapshots = report.snapshots;
    const latest = snapshots.at(-1);
    renderIncomeHistory(report.incomeChart);
    if (!latest) {
      if (report.latestRun?.status === "failed") {
        showNotice(`Latest collection failed: ${report.latestRun.message}`);
      } else {
        showNotice("No company snapshot yet. The first automatic collection runs at 19:00 UTC; run `npm run collect:once` to collect now.");
      }
      renderEmployees([]);
      renderStockItems([]);
      renderEvents(report.events);
      renderAnalysis(report.analysis);
      return;
    }

    document.getElementById("notice").classList.remove("visible");
    setText("company-name", latest.companyName || "Your company, in perspective.");
    setText("updated-at", new Date(latest.capturedAt).toLocaleString());
    setText("metric-ad", formatNumber(latest.advertisingBudget));
    setText("metric-price", formatNumber(latest.stockPrice));
    setText("metric-stock", formatNumber(latest.stockAmount));
    setText("metric-sold", formatNumber(latest.stockSold));
    setText("metric-sales", formatNumber(latest.totalSales));

    const labels = snapshots.map((snapshot) => snapshot.day);
    makeLineChart("sales-chart", labels, [
      { label: "Total sales", data: snapshots.map((snapshot) => snapshot.totalSales), borderColor: "#65e2bd", backgroundColor: "#65e2bd22", fill: true, yAxisID: "y" },
      { label: "Advertising budget", data: snapshots.map((snapshot) => snapshot.advertisingBudget), borderColor: "#8295ff", backgroundColor: "#8295ff", yAxisID: "y1" },
    ], {
      scales: {
        ...chartBase.scales,
        y1: { position: "right", grid: { drawOnChartArea: false }, ticks: { color: "#8290a5", font: { size: 9 } }, border: { display: false } },
      },
    });
    makeLineChart("stock-chart", labels, [
      { label: "Stock price", data: snapshots.map((snapshot) => snapshot.stockPrice), borderColor: "#f0bc72", backgroundColor: "#f0bc72", yAxisID: "y" },
      { label: "Stock amount", data: snapshots.map((snapshot) => snapshot.stockAmount), borderColor: "#65e2bd", backgroundColor: "#65e2bd", yAxisID: "y1" },
      { label: "Stock sold", data: snapshots.map((snapshot) => snapshot.stockSold), borderColor: "#8295ff", backgroundColor: "#8295ff", yAxisID: "y1" },
    ], {
      scales: {
        ...chartBase.scales,
        y1: { position: "right", grid: { drawOnChartArea: false }, ticks: { color: "#8290a5", font: { size: 9 } }, border: { display: false } },
      },
    });
    renderEmployees(report.employees);
    renderStockItems(report.stockItems);
    renderEvents(report.events);
    renderAnalysis(report.analysis);

    const failed = report.latestRun?.status === "failed";
    if (failed) showNotice(`Latest collection failed: ${report.latestRun.message}`);
    else {
      const metricLabels = {
        advertisingBudget: "advertising budget",
        stockPrice: "stock price",
        stockAmount: "stock amount",
        stockSold: "stock sold",
        totalSales: "total sales",
      };
      const missingMetrics = Object.entries(metricLabels)
        .filter(([key]) => latest[key] === null)
        .map(([, label]) => label);
      const employeeFields = [
        ["manualLabor", "manual labor"],
        ["intelligence", "intelligence"],
        ["endurance", "endurance"],
        ["drugAddiction", "addiction"],
        ["effectiveness", "effectiveness"],
        ["inactivity", "inactivity"],
      ];
      const missingEmployeeFields = report.employees.length
        ? employeeFields
            .filter(([key]) => report.employees.every((employee) => employee[key] === null))
            .map(([, label]) => label)
        : [];
      const messages = [];
      if (missingMetrics.length) {
        messages.push(`Not returned by the API: ${missingMetrics.join(", ")}.`);
      }
      if (missingEmployeeFields.length) {
        messages.push(
          `Employee data is missing ${missingEmployeeFields.join(", ")}. For full stats, the director's Limited/Full key or Custom key must have Include sensitive data enabled (key info: sensitive_data=true).`,
        );
      }
      if (messages.length) {
        showNotice(`${messages.join(" ")} Check the raw response and key access; missing values are not estimated.`);
      }
    }
  } catch (error) {
    showNotice(error instanceof Error ? error.message : "Could not load the company report.");
  }
}

document.getElementById("estimate-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!effectivenessModel?.ready || !effectivenessModel.coefficients) return;
  const form = new FormData(event.currentTarget);
  const manualLabor = Number(form.get("manualLabor"));
  const intelligence = Number(form.get("intelligence"));
  const endurance = Number(form.get("endurance"));
  const coefficients = effectivenessModel.coefficients;
  const estimate = effectivenessModel.intercept
    + coefficients.manualLabor * manualLabor
    + coefficients.intelligence * intelligence
    + coefficients.endurance * endurance;
  setText("estimate-result", `Estimated effectiveness: ${formatNumber(estimate)} (historical fit, not a guarantee)`);
});

document.getElementById("employee-rows").addEventListener("click", (event) => {
  const button = event.target instanceof Element
    ? event.target.closest("button[data-employee-id]")
    : null;
  if (button) loadEmployeeHistory(button.dataset.employeeId, button.dataset.employeeName);
});
document.getElementById("close-employee-history").addEventListener("click", closeEmployeeHistory);

loadReport();
