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
let effectivenessModelsByPosition = {};
let effectivenessRoleRequirements = [];
let employeeHistoryCharts = [];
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

function renderAnalysis(analysis, roleRequirements, observedRoles = []) {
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

  effectivenessModelsByPosition = analysis.effectivenessByPosition ?? {};
  const publishedRoles = roleRequirements ?? [];
  const mergedRoles = new Map(
    publishedRoles.map((role) => [`${role.companyTypeId}:${role.positionId}`, role]),
  );
  for (const observed of observedRoles ?? []) {
    const key = `${observed.companyTypeId}:${observed.positionId}`;
    if (!mergedRoles.has(key)) {
      mergedRoles.set(key, {
        ...observed,
        requiredManualLabor: null,
        requiredIntelligence: null,
        requiredEndurance: null,
      });
    }
  }
  effectivenessRoleRequirements = [...mergedRoles.values()].sort((a, b) =>
    a.positionName.localeCompare(b.positionName),
  );
  const roleSelect = document.getElementById("estimate-role");
  const previousPositionId = roleSelect.value;
  roleSelect.innerHTML = effectivenessRoleRequirements.length
    ? effectivenessRoleRequirements.map((role) =>
        `<option value="${role.positionId}">${escapeHtml(role.positionName)}</option>`,
      ).join("")
    : '<option value="">Role data unavailable</option>';
  roleSelect.disabled = effectivenessRoleRequirements.length === 0;
  if (effectivenessRoleRequirements.some((role) => String(role.positionId) === previousPositionId)) {
    roleSelect.value = previousPositionId;
  }
  updateEffectivenessEstimator();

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

function updateEffectivenessEstimator() {
  const roleSelect = document.getElementById("estimate-role");
  const role = effectivenessRoleRequirements.find((item) => String(item.positionId) === roleSelect.value);
  effectivenessModel = role
    ? effectivenessModelsByPosition[`${role.companyTypeId}:${role.positionId}`] ?? null
    : null;

  if (!role) {
    setText("effectiveness-observations", "Role unavailable");
    setText("effectiveness-status", "Collect a snapshot to load company roles and ideal (working-stats) effectiveness history.");
    setText("estimate-requirements", "Published minimum working stats are unavailable.");
  } else {
    const hasMinimums = role.requiredManualLabor !== null
      && role.requiredIntelligence !== null
      && role.requiredEndurance !== null;
    setText("estimate-requirements",
      hasMinimums
        ? `Minimum working stats — Manual labor: ${formatNumber(role.requiredManualLabor)} · Intelligence: ${formatNumber(role.requiredIntelligence)} · Endurance: ${formatNumber(role.requiredEndurance)}`
        : "Published minimum working stats are unavailable (requires Torn torn.companies access).",
    );
    setText(
      "effectiveness-observations",
      effectivenessModel ? `${effectivenessModel.observations} ${role.positionName} observations` : `No ${role.positionName} observations`,
    );
    setText(
      "effectiveness-status",
      effectivenessModel?.ready
        ? `Ideal (working-stats) fit · excludes addiction, inactivity, settled-in, merits, wrong gender, and manager/director/book boosts · R² ${effectivenessModel.rSquared === null ? "n/a" : effectivenessModel.rSquared.toFixed(2)}.`
        : effectivenessModel?.reason ?? `No historical ideal effectiveness data is available for ${role.positionName}.`,
    );
  }
  document.getElementById("estimate-button").disabled = !effectivenessModel?.ready;
  setText(
    "estimate-result",
    effectivenessModel?.ready
      ? "Enter the employee's M/I/E stats to estimate ideal (working-stats) effectiveness for this role."
      : "Estimates are unavailable until this role has sufficient varied history.",
  );
  updateEstimateRequirementWarning();
}

function updateEstimateRequirementWarning() {
  const role = effectivenessRoleRequirements.find(
    (item) => String(item.positionId) === document.getElementById("estimate-role").value,
  );
  const warning = document.getElementById("estimate-requirement-warning");
  if (
    !role
    || role.requiredManualLabor === null
    || role.requiredIntelligence === null
    || role.requiredEndurance === null
  ) {
    warning.hidden = true;
    return;
  }
  const requirements = [
    ["manualLabor", role.requiredManualLabor],
    ["intelligence", role.requiredIntelligence],
    ["endurance", role.requiredEndurance],
  ];
  warning.hidden = !requirements.some(([field, minimum]) => {
    const value = document.querySelector(`[name="${field}"]`).value;
    return value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) < minimum;
  });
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
  employeeHistoryCharts.forEach((chart) => chart.destroy());
  employeeHistoryCharts = [];
}

function renderEmployeeHistory(history) {
  clearEmployeeHistoryChart();
  const series = [
    { key: "manualLabor", label: "Manual labor", color: "#65e2bd" },
    { key: "intelligence", label: "Intelligence", color: "#8295ff" },
    { key: "endurance", label: "Endurance", color: "#f0bc72" },
    { key: "drugAddiction", label: "Addiction", color: "#ed8d9a" },
    { key: "effectiveness", label: "Effectiveness (total)", color: "#c29cff" },
    { key: "workingStatsEffectiveness", label: "Ideal effectiveness (working stats)", color: "#5ec8f8" },
    { key: "inactivity", label: "Inactivity", color: "#f0bc72" },
    { key: "managerBoost", label: "Manager gain", color: "#65e2bd" },
    { key: "directorBoost", label: "Director gain", color: "#8295ff" },
    { key: "bookBoost", label: "Book gain", color: "#c29cff" },
  ];
  const hasValues = history.some((entry) =>
    series.some(({ key }) => entry[key] !== null && entry[key] !== undefined),
  );
  setText(
    "employee-history-status",
    hasValues
      ? "Each value has its own scale for easier comparison. Daily values are collected at 19:00 UTC; missing API values are left blank."
      : "No daily stats, addiction, or effectiveness values were returned for this employee.",
  );
  const container = document.getElementById("employee-history-charts");
  container.innerHTML = series.map(({ key, label }) => {
    const id = `employee-history-${key}`;
    return `<article class="employee-history-card">
      <h3>${label}</h3>
      <div id="${id}-chart-wrap" class="employee-history-chart-wrap">
        <canvas id="${id}-chart" aria-label="Daily ${label.toLowerCase()} history"></canvas>
      </div>
    </article>`;
  }).join("");

  series.forEach(({ key, label, color }) => {
    const values = history.map((entry) => entry[key] ?? null);
    const chartWrap = document.getElementById(`employee-history-${key}-chart-wrap`);
    if (!values.some((value) => value !== null)) {
      chartWrap.innerHTML = '<p class="employee-history-empty">No values returned.</p>';
      return;
    }

    employeeHistoryCharts.push(makeLineChart(
      `employee-history-${key}-chart`,
      history.map((entry) => entry.day),
      [{
        label,
        data: values,
        borderColor: color,
        backgroundColor: `${color}22`,
        fill: true,
        spanGaps: false,
      }],
      {
        plugins: {
          ...chartBase.plugins,
          legend: { display: false },
          tooltip: {
            ...chartBase.plugins.tooltip,
            callbacks: { label: (context) => `${label}: ${formatNumber(context.parsed.y)}` },
          },
        },
        scales: {
          ...chartBase.scales,
          y: {
            ...chartBase.scales.y,
            ticks: {
              ...chartBase.scales.y.ticks,
              callback: (value) => formatNumber(value),
            },
          },
        },
      },
    ));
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
      renderAnalysis(report.analysis, report.roleRequirements, report.observedRoles);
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
    const latestDateMs = Date.parse(`${latest.day}T00:00:00.000Z`);
    const weeklyWindowStart = new Date(latestDateMs - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const weeklySalesValues = snapshots
      .filter((snapshot) =>
        snapshot.day >= weeklyWindowStart
        && snapshot.day <= latest.day
        && snapshot.totalSales !== null
        && snapshot.totalSales !== undefined
        && Number.isFinite(Number(snapshot.totalSales)),
      )
      .map((snapshot) => Number(snapshot.totalSales));
    const weeklySales = weeklySalesValues.length
      ? weeklySalesValues.reduce((sum, value) => sum + value, 0)
      : null;
    setText("metric-sales-weekly", formatNumber(weeklySales));
    setText(
      "metric-sales-note",
      weeklySalesValues.length === 7
        ? "7-day running total"
        : weeklySalesValues.length
          ? `${weeklySalesValues.length} of 7 days`
          : "7-day running total",
    );

    const labels = snapshots.map((snapshot) => snapshot.day);
    makeLineChart("sales-chart", labels, [
      { label: "Total sales", data: snapshots.map((snapshot) => snapshot.totalSales), borderColor: "#65e2bd", backgroundColor: "#65e2bd22", fill: true, yAxisID: "y" },
      { label: "Advertising budget", data: snapshots.map((snapshot) => snapshot.advertisingBudget), borderColor: "#8295ff", backgroundColor: "#8295ff", yAxisID: "y1" },
      { label: "Total addiction", data: snapshots.map((snapshot) => snapshot.totalAddiction), borderColor: "#ef5350", backgroundColor: "#ef5350", yAxisID: "y2" },
    ], {
      scales: {
        ...chartBase.scales,
        y1: { position: "right", grid: { drawOnChartArea: false }, ticks: { color: "#8290a5", font: { size: 9 } }, border: { display: false } },
        y2: { position: "right", reverse: true, grid: { drawOnChartArea: false }, ticks: { color: "#ef5350", font: { size: 9 } }, title: { display: true, text: "Total addiction (inverted)", color: "#ef5350", font: { size: 9 } }, border: { display: false } },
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
    renderAnalysis(report.analysis, report.roleRequirements, report.observedRoles);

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
  const role = effectivenessRoleRequirements.find(
    (item) => String(item.positionId) === document.getElementById("estimate-role").value,
  );
  setText(
    "estimate-result",
    `Estimated ideal ${role?.positionName ?? "role"} effectiveness (working stats only): ${formatNumber(estimate)} (historical fit, not a guarantee)`,
  );
});
document.getElementById("estimate-role").addEventListener("change", updateEffectivenessEstimator);
document.querySelectorAll('#estimate-form input[type="number"]').forEach((input) => {
  input.addEventListener("input", updateEstimateRequirementWarning);
});

document.getElementById("employee-rows").addEventListener("click", (event) => {
  const button = event.target instanceof Element
    ? event.target.closest("button[data-employee-id]")
    : null;
  if (button) loadEmployeeHistory(button.dataset.employeeId, button.dataset.employeeName);
});
document.getElementById("close-employee-history").addEventListener("click", closeEmployeeHistory);

loadReport();
