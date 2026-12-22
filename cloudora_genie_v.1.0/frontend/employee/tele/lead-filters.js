console.log("Lead Filters JS Loaded ✓");

// ----------------------------------------------
// CONFIG
// ----------------------------------------------
const API_BASE = "https://cloudora-production.up.railway.app";

let allLeads = [];
let filteredLeads = [];
let selectedLeadIds = [];

let categoryFilters = [];
let cityFilters = [];

const EMPLOYEE_UUID = localStorage.getItem("employee_uuid");
const EMPLOYEE_CODE = localStorage.getItem("employee_id");

const qs = (id) => document.getElementById(id);

// ----------------------------------------------
// BACK BUTTON
// ----------------------------------------------
function goBack() {
    window.location.href = "./dashboard.html";
}

// ----------------------------------------------
// MAIN SEARCH FUNCTION
// ----------------------------------------------
async function searchLeads() {

    const params = new URLSearchParams({
        category: qs("fCategory").value.trim(),
        city: qs("fCity").value.trim(),
        country: qs("fCountry").value.trim(),
        freshness: qs("fFreshness").value,
        assigned: qs("fAssigned").value,
        employee_id: EMPLOYEE_UUID || "",
    });

    try {
        const res = await fetch(`${API_BASE}/api/extract/raw?${params.toString()}`);

        if (!res.ok) {
            alert("Backend not reachable");
            return;
        }

        const json = await res.json();
        console.log("RAW FILTER RESPONSE:", json);

        if (!json.ok) {
            alert("Backend error: Cannot load leads");
            return;
        }

        allLeads = Array.isArray(json.leads) ? json.leads : [];
        filteredLeads = [...allLeads];

        qs("tableWrap").style.display = "block";

        buildFilterMenus();
        applyFilters();
        renderTable();

    } catch (err) {
        console.error("FILTER ERROR:", err);
        alert("Network error occurred");
    }
}

// ----------------------------------------------
// BUILD CATEGORY + CITY FILTER MENUS
// ----------------------------------------------
function buildFilterMenus() {
    const catMenu = qs("category-filter");
    const cityMenu = qs("city-filter");

    const categories = [...new Set(allLeads.map(l => l.category).filter(Boolean))];
    const cities = [...new Set(allLeads.map(l => l.city).filter(Boolean))];

    // CATEGORY MENU
    catMenu.innerHTML = categories
        .map(c => `<label><input type="checkbox" value="${c}" onchange="toggleFilter('category', this)"> ${c}</label>`)
        .join("");

    // CITY MENU
    cityMenu.innerHTML = cities
        .map(c => `<label><input type="checkbox" value="${c}" onchange="toggleFilter('city', this)"> ${c}</label>`)
        .join("");
}

// ----------------------------------------------
// FILTER CHANGE HANDLER
// ----------------------------------------------
function toggleFilter(type, checkbox) {

    if (type === "category") {
        checkbox.checked
            ? categoryFilters.push(checkbox.value)
            : categoryFilters = categoryFilters.filter(v => v !== checkbox.value);
    }

    if (type === "city") {
        checkbox.checked
            ? cityFilters.push(checkbox.value)
            : cityFilters = cityFilters.filter(v => v !== checkbox.value);
    }

    applyFilters();
}

// ----------------------------------------------
// APPLY FILTERS TO TABLE
// ----------------------------------------------
function applyFilters() {
    filteredLeads = allLeads.filter(l => {

        const catMatch = categoryFilters.length === 0 || categoryFilters.includes(l.category);
        const cityMatch = cityFilters.length === 0 || cityFilters.includes(l.city);

        return catMatch && cityMatch;
    });

    qs("resultCount").innerText = `${filteredLeads.length} leads found`;
    renderTable();
}

// ----------------------------------------------
// SORTING FUNCTION
// ----------------------------------------------
let sortState = {};

function sortBy(key) {

    if (!sortState[key]) sortState[key] = "asc";

    const order = sortState[key];

    filteredLeads.sort((a, b) => {
        const x = (a[key] || "").toString().toLowerCase();
        const y = (b[key] || "").toString().toLowerCase();
        return order === "asc" ? x.localeCompare(y) : y.localeCompare(x);
    });

    sortState[key] = order === "asc" ? "desc" : "asc";

    renderTable();
}

// ----------------------------------------------
// RENDER TABLE ROWS
// ----------------------------------------------
function escapeHtml(value) {
    return String(value ?? "-").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
}

function renderTable() {
    const tbody = qs("leadList");
    tbody.innerHTML = "";
    filteredLeads.forEach(l => {
        const id = String(l.id || "");
        const row = document.createElement("tr");
        row.innerHTML = `
            <td><input type="checkbox" class="rowCheck" value="${escapeHtml(id)}" aria-label="Select lead"></td>
            <td>${escapeHtml(l.name)}</td>
            <td>${escapeHtml(l.phone)}</td>
            <td>${escapeHtml(l.website)}</td>
            <td>${escapeHtml(l.category)}</td>
            <td>${escapeHtml(l.city)}</td>`;
        row.querySelector(".rowCheck").addEventListener("change", () => toggleSelect(id));
        row.querySelectorAll("td:not(:first-child)").forEach(cell => cell.addEventListener("click", () => openPopup(id)));
        tbody.appendChild(row);
    });
}

// ----------------------------------------------
// SELECT ALL
// ----------------------------------------------
function toggleSelectAll(master) {
    const boxes = document.querySelectorAll(".rowCheck");

    selectedLeadIds = [];

    boxes.forEach(cb => {
        cb.checked = master.checked;
        if (master.checked) selectedLeadIds.push(cb.value);
    });

    qs("assignBtn").style.display =
        selectedLeadIds.length > 0 ? "block" : "none";
}

// ----------------------------------------------
// INDIVIDUAL SELECT
// ----------------------------------------------
function toggleSelect(id) {
    if (selectedLeadIds.includes(id)) {
        selectedLeadIds = selectedLeadIds.filter(x => x !== id);
    } else {
        selectedLeadIds.push(id);
    }

    qs("assignBtn").style.display =
        selectedLeadIds.length > 0 ? "block" : "none";
}

// ----------------------------------------------
// POPUP PREVIEW
// ----------------------------------------------
function openPopup(id) {
    const L = filteredLeads.find(l => l.id === id);
    if (!L) return;

    qs("pName").innerText = L.name || "-";
    qs("pPhone").innerText = L.phone || "-";
    qs("pEmail").innerText = L.email || "-";
    qs("pCity").innerText = L.city || "-";
    qs("pCountry").innerText = L.country || "-";
    qs("pCategory").innerText = L.category || "-";
    qs("pWebsite").href = L.website || "#";
    qs("pWebsite").rel = "noopener noreferrer";

    qs("leadPopup").style.display = "flex";
}

function closePopup() {
    qs("leadPopup").style.display = "none";
}

// ----------------------------------------------
// ASSIGN SELECTED LEADS
// ----------------------------------------------
async function assignSelected() {
    if (!EMPLOYEE_UUID) {
        alert("Employee session ID is missing. Please log out and log in again.");
        return;
    }
    if (selectedLeadIds.length === 0) return alert("Please select leads first.");

    const button = qs("assignBtn");
    button.disabled = true;
    button.textContent = "Assigning...";
    try {
        const res = await fetch(`${API_BASE}/api/extract/assign-selected`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lead_ids: selectedLeadIds, employee_id: EMPLOYEE_UUID })
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
            alert(`Assignment failed: ${json.message || json.error || `HTTP ${res.status}`}`);
            return;
        }
        const failedCount = Array.isArray(json.failed) ? json.failed.length : 0;
        alert(`${json.assigned || 0} leads assigned to ${EMPLOYEE_CODE || "your account"}.${failedCount ? ` ${failedCount} could not be assigned; see console for details.` : ""}`);
        if (failedCount) console.warn("Lead assignment failures:", json.failed);
        selectedLeadIds = [];
        button.style.display = "none";
        await searchLeads();
    } catch (err) {
        console.error("ASSIGN ERROR:", err);
        alert(`Assignment request failed: ${err.message}`);
    } finally {
        button.disabled = false;
        button.textContent = "Assign Selected";
    }
}
