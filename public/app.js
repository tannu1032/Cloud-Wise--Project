const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const fmtINR = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");

// Tab navigation
$$(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$(".tab").forEach((b) => b.classList.remove("active"));
    $$(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $(`#tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// Range label sync
$$('input[type="range"][data-label]').forEach((input) => {
  input.addEventListener("input", () => {
    $(`#${input.dataset.label}`).textContent = input.value;
  });
});

// Health check
async function checkHealth() {
  const pill = $("#health-pill");
  try {
    const res = await fetch("/health");
    const data = await res.json();
    if (res.ok && data.status === "ok") {
      pill.textContent = `API Healthy • ${data.uptimeSeconds}s up`;
      pill.className = "pill pill-ok";
    } else {
      throw new Error("Unhealthy");
    }
  } catch {
    pill.textContent = "API Offline";
    pill.className = "pill pill-err";
  }
}

// Advisor submit
async function runAdvisor() {
  const fd = new FormData($("#advisor-form"));
  const payload = {
    controlNeeded: fd.get("controlNeeded"),
    devopsSkill: fd.get("devopsSkill"),
    trafficPattern: fd.get("trafficPattern"),
    dataSensitivity: fd.get("dataSensitivity"),
    timeToMarket: fd.get("timeToMarket"),
    customOsRequired: fd.get("customOsRequired") === "on",
    multiOrgSharing: fd.get("multiOrgSharing") === "on"
  };

  const res = await fetch("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();

  const colors = { IaaS: "#38bdf8", PaaS: "#22c55e", SaaS: "#a78bfa" };
  const barsHtml = data.serviceBreakdown
    .map(
      (item) => `
      <div class="bar-row">
        <div class="bar-header">
          <strong>${item.model}</strong>
          <span>${item.score}% fit</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${item.score}%; background:${colors[item.model]};"></div>
        </div>
        ${
          item.reasons.length
            ? `<ul class="list-tight">${item.reasons.map((r) => `<li>${r}</li>`).join("")}</ul>`
            : ""
        }
      </div>`
    )
    .join("");

  const nistHtml = data.characteristics
    .map(
      (c) => `
      <div class="nist-item">
        <div><strong>${c.name}</strong><br/><span class="muted" style="margin:0;font-size:0.8rem">${c.note}</span></div>
        <span style="color:var(--primary);font-weight:700;white-space:nowrap">${c.fit}</span>
      </div>`
    )
    .join("");

  $("#advisor-result").innerHTML = `
    <div style="margin-bottom:14px;">
      <span class="badge-hero">Best: ${data.recommendedService}</span>
      <span class="badge-deploy">${data.deploymentModel}</span>
    </div>
    <p class="muted" style="margin-bottom:10px;">${data.deploymentReasons.join(" ")}</p>
    ${barsHtml}
    <h3 style="margin:18px 0 6px;font-size:0.95rem;">NIST Cloud Characteristics Mapping</h3>
    <div class="nist-grid">${nistHtml}</div>
  `;
}

// Cost compare submit
async function runCostCompare() {
  const fd = new FormData($("#cost-form"));
  const payload = {
    rollSuffix: Number(fd.get("rollSuffix")),
    vcpus: Number(fd.get("vcpus")),
    ramGb: Number(fd.get("ramGb")),
    storageGb: Number(fd.get("storageGb")),
    bandwidthGb: Number(fd.get("bandwidthGb")),
    users: Number(fd.get("users")),
    opsHours: Number(fd.get("opsHours"))
  };

  const res = await fetch("/api/cost-compare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  const maxTotal = Math.max(...data.models.map((m) => m.total), 1);

  const cardsHtml = data.models
    .map((m, idx) => {
      const pct = Math.round((m.total / maxTotal) * 100);
      const isBest = idx === 0;
      return `
        <div class="cost-card ${isBest ? "best" : ""}">
          <div class="cost-card-head">
            <div>
              <strong>${m.model}</strong>
              ${isBest ? '<span style="color:var(--green);font-size:0.78rem;margin-left:6px;font-weight:700;">LOWEST COST</span>' : ""}
            </div>
            <div class="cost-amount">${fmtINR(m.total)}/mo</div>
          </div>
          <div class="bar-track" style="margin-bottom:8px;">
            <div class="bar-fill" style="width:${pct}%; background:${isBest ? "var(--green)" : "var(--primary)"};"></div>
          </div>
          ${m.items.map((it) => `<div class="cost-line"><span>${it.label}</span><span>${fmtINR(it.cost)}</span></div>`).join("")}
        </div>
      `;
    })
    .join("");

  $("#cost-result").innerHTML = `
    <p class="muted" style="margin-bottom:8px;">
      ${data.rateCardVariant.note} &bull; Saving up to <strong>${fmtINR(data.savingsVsHighest)}/mo</strong> with <strong>${data.cheapestModel}</strong>.
    </p>
    <div class="cost-cards">${cardsHtml}</div>
  `;

  loadRateCard(payload.rollSuffix);
}

// 24h auto-scaling simulator
async function runScaling() {
  const fd = new FormData($("#scaling-form"));
  const payload = {
    profile: fd.get("profile"),
    minInstances: Number(fd.get("minInstances")),
    maxInstances: Number(fd.get("maxInstances")),
    scaleUpCpu: Number(fd.get("scaleUpCpu")),
    scaleDownCpu: Number(fd.get("scaleDownCpu"))
  };

  const res = await fetch("/api/simulate-scaling", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  const s = data.summary;

  $("#scaling-summary").innerHTML = `
    <div class="kpi"><div class="kpi-label">Auto-Scaled Daily Cost</div><div class="kpi-val" style="color:var(--green)">${fmtINR(s.autoScaledDailyCost)}</div></div>
    <div class="kpi"><div class="kpi-label">Fixed Peak Daily Cost</div><div class="kpi-val">${fmtINR(s.fixedDailyCost)}</div></div>
    <div class="kpi"><div class="kpi-label">Daily Savings</div><div class="kpi-val" style="color:var(--primary)">${s.savingsPercent}% (${fmtINR(s.savingsDaily)})</div></div>
    <div class="kpi"><div class="kpi-label">Monthly Projected Savings</div><div class="kpi-val">${fmtINR(s.monthlyProjectedSavings)}</div></div>
    <div class="kpi"><div class="kpi-label">Peak Instances / SLA Breaches</div><div class="kpi-val">${s.peakInstances} / <span style="color:${s.slaViolations ? "var(--red)" : "var(--green)"}">${s.slaViolations}</span></div></div>
  `;

  // Simple crisp SVG chart
  const w = 960;
  const h = 230;
  const padL = 44;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const maxRps = Math.max(...data.hours.map((x) => x.rps), 100);
  const maxInst = Math.max(...data.hours.map((x) => x.instances), s.maxInstances, 1);

  const xPos = (i) => padL + (i / 23) * (w - padL - padR);
  const yRps = (v) => padT + (1 - v / maxRps) * (h - padT - padB);
  const yInst = (v) => padT + (1 - v / maxInst) * (h - padT - padB);

  const rpsPoints = data.hours.map((pt, i) => `${xPos(i)},${yRps(pt.rps)}`).join(" ");
  const bars = data.hours
    .map((pt, i) => {
      const bx = xPos(i) - 9;
      const by = yInst(pt.instances);
      const bh = h - padB - by;
      const col = pt.action === "scale-out" ? "rgba(245,158,11,0.55)" : pt.action === "scale-in" ? "rgba(34,197,94,0.45)" : "rgba(56,189,248,0.32)";
      return `<rect x="${bx}" y="${by}" width="18" height="${Math.max(2, bh)}" fill="${col}" rx="3"></rect>`;
    })
    .join("");

  const labels = data.hours
    .filter((_, i) => i % 2 === 0)
    .map((pt) => `<text x="${xPos(pt.hour)}" y="${h - 10}" fill="#94a3b8" font-size="11" text-anchor="middle">${pt.label}</text>`)
    .join("");

  $("#scaling-chart").innerHTML = `
    <div style="display:flex;gap:14px;font-size:0.8rem;margin-bottom:6px;color:#cbd5e1;">
      <span>&#9632; <span style="color:#38bdf8">Active Instances</span> (bars)</span>
      <span>&#9473; <span style="color:#a78bfa">Traffic RPS</span> (line)</span>
      <span>&#9632; <span style="color:#f59e0b">Scale-Out</span></span>
      <span>&#9632; <span style="color:#22c55e">Scale-In</span></span>
    </div>
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="230" role="img" aria-label="24 hour auto-scaling chart">
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="#2a395c" />
      ${bars}
      <polyline fill="none" stroke="#a78bfa" stroke-width="2.5" points="${rpsPoints}" />
      ${labels}
    </svg>
  `;

  $("#scaling-table-wrap").innerHTML = `
    <table>
      <thead>
        <tr><th>Hour</th><th>Traffic (RPS)</th><th>Instances</th><th>CPU %</th><th>Action</th><th>Hourly Cost</th></tr>
      </thead>
      <tbody>
        ${data.hours
          .map(
            (pt) => `
          <tr>
            <td>${pt.label}</td>
            <td>${pt.rps}</td>
            <td>${pt.instances}</td>
            <td style="color:${pt.slaBreached ? "var(--red)" : "inherit"}">${pt.cpu}%${pt.slaBreached ? " !" : ""}</td>
            <td>${pt.action}</td>
            <td>${fmtINR(pt.hourlyCost)}</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>
  `;
}

// Rate card loader
async function loadRateCard(roll = 42) {
  const res = await fetch(`/api/rate-card?roll=${encodeURIComponent(roll)}`);
  const card = await res.json();
  $("#ratecard-variant-note").textContent = `${card.provider} • ${card.variant.note}`;

  const renderSection = (title, obj) => `
    <h3 style="margin:12px 0 6px;font-size:0.95rem;color:var(--primary)">${title}</h3>
    <table>
      <tbody>
        ${Object.entries(obj)
          .map(([k, v]) => `<tr><td>${k}</td><td style="text-align:right;font-weight:600">${fmtINR(v)}</td></tr>`)
          .join("")}
      </tbody>
    </table>
  `;

  $("#ratecard-tables").innerHTML =
    renderSection("IaaS Rates", card.iaas) +
    renderSection("PaaS Rates", card.paas) +
    renderSection("SaaS Rates", card.saas);
}

// Scenarios loader
async function loadScenarios() {
  const res = await fetch("/api/scenarios");
  const { scenarios } = await res.json();
  $("#scenarios-list").innerHTML = scenarios
    .map(
      (sc) => `
      <div class="scenario-item">
        <div>
          <h3>${sc.name}</h3>
          <p>${sc.description}</p>
        </div>
        <button class="btn btn-secondary" data-scenario="${sc.id}">Load</button>
      </div>`
    )
    .join("");

  $$("[data-scenario]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sc = scenarios.find((x) => x.id === btn.dataset.scenario);
      if (!sc) return;
      const af = $("#advisor-form");
      af.controlNeeded.value = sc.advisor.controlNeeded;
      af.devopsSkill.value = sc.advisor.devopsSkill;
      af.trafficPattern.value = sc.advisor.trafficPattern;
      af.dataSensitivity.value = sc.advisor.dataSensitivity;
      af.timeToMarket.value = sc.advisor.timeToMarket;
      af.customOsRequired.checked = sc.advisor.customOsRequired;
      af.multiOrgSharing.checked = sc.advisor.multiOrgSharing;

      const cf = $("#cost-form");
      Object.entries(sc.cost).forEach(([k, v]) => {
        if (cf[k]) {
          cf[k].value = v;
          if (cf[k].dataset.label) $(`#${cf[k].dataset.label}`).textContent = v;
        }
      });

      const sf = $("#scaling-form");
      sf.profile.value = sc.scaling.profile;
      sf.minInstances.value = sc.scaling.minInstances;
      sf.maxInstances.value = sc.scaling.maxInstances;
      sf.scaleUpCpu.value = sc.scaling.scaleUpCpu;
      sf.scaleDownCpu.value = sc.scaling.scaleDownCpu;

      runAdvisor();
      runCostCompare();
      runScaling();
      $$(".tab")[0].click();
    });
  });
}

// Login modal
$("#login-btn").addEventListener("click", () => $("#login-modal").classList.remove("hidden"));
$("#login-close").addEventListener("click", () => $("#login-modal").classList.add("hidden"));
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") })
  });
  const data = await res.json();
  if (res.ok && data.ok) {
    $("#login-btn").textContent = data.user.name;
    $("#login-modal").classList.add("hidden");
    $("#login-error").textContent = "";
  } else {
    $("#login-error").textContent = data.error || "Login failed.";
  }
});

// Print / Export
$("#print-btn").addEventListener("click", () => window.print());

// Form listeners
$("#advisor-form").addEventListener("submit", (e) => { e.preventDefault(); runAdvisor(); });
$("#cost-form").addEventListener("submit", (e) => { e.preventDefault(); runCostCompare(); });
$("#scaling-form").addEventListener("submit", (e) => { e.preventDefault(); runScaling(); });

// Initial boot
checkHealth();
runAdvisor();
runCostCompare();
runScaling();
loadScenarios();
