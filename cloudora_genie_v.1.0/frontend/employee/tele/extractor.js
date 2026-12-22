function goBack() {
  // Keep navigation within the employee area; use a safe fallback if dashboard is missing.
  window.location.href = "./dashboard.html";
}

function getSelectedCategory() {
  return document.getElementById("customCategory").value.trim() ||
    document.getElementById("popularCategory").value.trim();
}
function getSelectedCity() {
  return document.getElementById("customCity").value.trim() ||
    document.getElementById("popularCity").value.trim();
}
function showProgress(percent, label = "Extracting leads") {
  document.getElementById("progressBox").classList.remove("hidden");
  document.getElementById("progressText").innerText = `${label}... ${percent}%`;
  document.getElementById("progressFill").style.width = `${percent}%`;
}
function showResult(html) {
  const box = document.getElementById("resultBox");
  box.classList.remove("hidden");
  box.innerHTML = html;
}

async function startExtraction() {
  const category = getSelectedCategory();
  const city = getSelectedCity();
  const modeInput = document.querySelector("input[name='mode']:checked");
  const employeeUuid = localStorage.getItem("employee_uuid");
  const button = document.getElementById("extractBtn");

  if (!category || !city) return alert("Please select a business category and city.");
  if (!modeInput) return alert("Please select an extraction mode.");
  if (!window.CONFIG?.BACKEND) return alert("Backend configuration did not load. Refresh the page and try again.");

  const mode = modeInput.value;
  button.disabled = true;
  document.getElementById("resultBox").classList.add("hidden");
  showProgress(15, "Preparing request");

  try {
    const endpoint = mode === "live" ? "/api/extract/live" : "/api/extract/from-db";
    showProgress(45, mode === "live" ? "Searching business listings" : "Searching saved leads");
    const response = await fetch(`${CONFIG.BACKEND}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, city, employee_id: employeeUuid })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || data.message || `Request failed (${response.status})`);

    showProgress(100, "Completed");
    const saved = Number(data.saved || 0);
    const assigned = Number(data.assigned || 0);
    const matched = Number(data.matched || 0);
    showResult(`
      <h3>${mode === "live" ? "Extraction completed" : "Database search completed"}</h3>
      <p><strong>New leads saved:</strong> ${saved}</p>
      <p><strong>Existing leads found:</strong> ${matched}</p>
      <p><strong>Leads assigned:</strong> ${assigned}</p>
      <p class="field-hint">Newly extracted leads are saved as unassigned until you select and assign them from Lead Filters.</p>
      <button type="button" onclick="goToFilters()" class="extract-btn">Review leads &amp; assign</button>
    `);
  } catch (error) {
    console.error("EXTRACTION ERROR:", error);
    showResult(`<h3 style="color:#b42318">Extraction failed</h3><p>${String(error.message || "Unknown error").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}</p>`);
  } finally {
    button.disabled = false;
  }
}
function goToFilters() { window.location.href = "./lead-filters.html"; }
