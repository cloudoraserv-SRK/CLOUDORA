console.log("EXTRACTOR ROUTES LOADED");

import express from "express";
import { supabase } from "../api/supabase.js";
import { extract as serpExtract } from "../services/serp_worker.js";
import { sendSalesEmail } from "../utils/mailer.js";

const router = express.Router();

async function getAssignedPendingLead(employee_id) {
  return supabase
    .from("scraped_leads_assignments")
    .select("id, status, scraped_leads(*)")
    .eq("employee_id", employee_id)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1);
}

async function getFallbackRawLead(department) {
  let query = supabase
    .from("scraped_leads")
    .select("*")
    .is("assigned_to", null)
    .eq("status", "raw")
    .limit(1);

  if (department?.includes("domestic")) {
    query = query.eq("country", "India");
  } else if (department) {
    query = query.neq("country", "India");
  }

  return query;
}

/* -------------------------------------------------------
   1) LIVE EXTRACTION
-------------------------------------------------------- */
router.post("/live", async (req, res) => {
    const { category, city } = req.body;

    try {
        const leads = await serpExtract(category, city);
        let savedCount = 0;

        for (let lead of leads) {
            let rawId = null;

            if (lead.website) {
                const { data: exists } = await supabase
                    .from("scraped_leads")
                    .select("id")
                    .eq("website", lead.website)
                    .maybeSingle();

                if (exists) rawId = exists.id;
            }

            if (!rawId) {
                const { data: raw, error } = await supabase
                    .from("scraped_leads")
                    .insert({
                        name: lead.name || null,
                        phone: lead.phone || null,
                        email: lead.email || null,
                        address: lead.address || null,
                        category,
                        city,
                        website: lead.website || null,
                        source: "serpapi",
                        assigned_to: null,
                        status: "raw",
                        country: lead.country || null
                    })
                    .select()
                    .single();

                if (!error) {
                    savedCount++;
                    rawId = raw.id;
                }
            }
        }

        return res.json({ ok: true, saved: savedCount });
    } catch (err) {
        return res.json({ ok: false, error: err.message });
    }
});

/* -------------------------------------------------------
   1B) SEARCH EXISTING CRM LEADS
-------------------------------------------------------- */
router.post("/from-db", async (req, res) => {
  const category = String(req.body?.category || "").trim();
  const city = String(req.body?.city || "").trim();
  if (!category || !city) {
    return res.status(400).json({ ok: false, error: "category and city are required" });
  }
  try {
    const { data, error } = await supabase
      .from("scraped_leads")
      .select("id, name, phone, email, website, category, city, country, status, assigned_to")
      .ilike("category", `%${category}%`)
      .ilike("city", `%${city}%`)
      .is("assigned_to", null)
      .eq("status", "raw")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) return res.status(500).json({ ok: false, error: error.message });
    return res.json({ ok: true, saved: 0, assigned: 0, matched: data?.length || 0 });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/* -------------------------------------------------------
   2) RAW FILTER ENGINE
-------------------------------------------------------- */
router.get("/raw", async (req, res) => {
  const { search, category, city, country, freshness = "all", assigned = "unassigned", employee_id } = req.query;

  try {
    let query = supabase.from("scraped_leads").select("*");

    // Do not force unassigned here: that made the "Assigned to Me" filter impossible.
    if (assigned === "unassigned") {
      query = query.is("assigned_to", null).eq("status", "raw");
    } else if (assigned === "me") {
      if (!employee_id) {
        return res.status(400).json({ ok: false, error: "employee_id (employee UUID) is required for assigned=me" });
      }
      query = query.eq("assigned_to", employee_id);
    } else if (assigned === "any") {
      // Intentionally include both assigned and unassigned records.
    }

    if (category) query = query.ilike("category", `%${category}%`);
    if (city) query = query.ilike("city", `%${city}%`);
    if (country) query = query.ilike("country", `%${country}%`);

    if (freshness !== "all") {
      const days = Number(freshness);
      if (!Number.isFinite(days) || days < 1 || days > 3650) {
        return res.status(400).json({ ok: false, error: "Invalid freshness value" });
      }
      query = query.gte("created_at", new Date(Date.now() - days * 86400000).toISOString());
    }

    if (search) {
      const safeSearch = String(search).replace(/[,%()]/g, " ").trim();
      if (safeSearch) {
        query = query.or(`name.ilike.%${safeSearch}%,phone.ilike.%${safeSearch}%,email.ilike.%${safeSearch}%,address.ilike.%${safeSearch}%,website.ilike.%${safeSearch}%`);
      }
    }

    const { data, error } = await query.order("created_at", { ascending: false }).limit(500);
    if (error) return res.status(500).json({ ok: false, error: error.message });
    return res.json({ ok: true, leads: data || [] });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/* -------------------------------------------------------
   3) ASSIGN SELECTED LEADS
   employee_id must be the employees.id UUID, not employees.employee_id.
-------------------------------------------------------- */
router.post("/assign-selected", async (req, res) => {
  const leadIds = Array.isArray(req.body?.lead_ids) ? [...new Set(req.body.lead_ids)] : [];
  const employeeId = String(req.body?.employee_id || "").trim();

  if (!employeeId || leadIds.length === 0) {
    return res.status(400).json({ ok: false, error: "lead_ids and employee UUID are required" });
  }
  if (leadIds.length > 300) {
    return res.status(400).json({ ok: false, error: "Maximum 300 leads can be assigned per request" });
  }

  try {
    const { data: employee, error: employeeError } = await supabase
      .from("employees")
      .select("id, employee_id, name, full_name, department, status")
      .eq("id", employeeId)
      .maybeSingle();

    if (employeeError) return res.status(500).json({ ok: false, error: employeeError.message });
    if (!employee || employee.status !== "active") {
      return res.status(404).json({ ok: false, error: "Active employee not found. Login again and retry." });
    }

    const { count, error: countError } = await supabase
      .from("scraped_leads_assignments")
      .select("id", { count: "exact", head: true })
      .eq("employee_id", employeeId)
      .eq("status", "pending");

    if (countError) return res.status(500).json({ ok: false, error: countError.message });
    const remaining = Math.max(0, 300 - (count || 0));
    if (remaining === 0) {
      return res.status(409).json({ ok: false, error: "LEAD_LIMIT_REACHED", message: "Employee already has 300 active leads" });
    }

    let assigned = 0;
    const failed = [];
    for (const leadId of leadIds.slice(0, remaining)) {
      // Claim the lead first. The null check prevents two employees claiming the same row.
      const { data: claimed, error: claimError } = await supabase
        .from("scraped_leads")
        .update({ assigned_to: employeeId, status: "pending" })
        .eq("id", leadId)
        .is("assigned_to", null)
        .select("id")
        .maybeSingle();

      if (claimError || !claimed) {
        failed.push({ lead_id: leadId, reason: claimError?.message || "Already assigned or lead not found" });
        continue;
      }

      const { error: insertError } = await supabase
        .from("scraped_leads_assignments")
        .insert({ scraped_lead_id: leadId, employee_id: employeeId, status: "pending" });

      if (insertError) {
        // Roll back the claim so it does not become an orphaned assigned lead.
        await supabase.from("scraped_leads")
          .update({ assigned_to: null, status: "raw" })
          .eq("id", leadId)
          .eq("assigned_to", employeeId);
        failed.push({ lead_id: leadId, reason: insertError.message });
        continue;
      }
      assigned++;
    }

    return res.json({ ok: true, assigned, failed, remaining_capacity: remaining - assigned, employee: { employee_id: employee.employee_id, name: employee.name || null } });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/* -------------------------------------------------------
   4) NEXT LEAD (pending only, sorted by creation time)
-------------------------------------------------------- */
router.post("/next-lead", async (req, res) => {
  const { employee_id, department } = req.body;

  if (!employee_id) {
    return res.status(400).json({ ok: false, error: "employee_id required" });
  }

  try {
    const { data: assigned, error } = await getAssignedPendingLead(employee_id);

    if (error) return res.json({ ok: false, error });

    if (assigned && assigned.length > 0) {
      return res.json({
        ok: true,
        assignment_id: assigned[0].id,
        lead: assigned[0].scraped_leads,
        mode: "assigned"
      });
    }

    // Telecalling flow should not silently auto-pull fresh raw leads.
    if (!department) {
      return res.json({ ok: false, message: "NO_LEADS" });
    }

    await supabase.rpc("expire_old_assignments");

    const { data: raw, error: rawError } = await getFallbackRawLead(department);

    if (rawError) {
      return res.json({ ok: false, error: rawError });
    }

    if (!raw || raw.length === 0) {
      return res.json({ ok: false, message: "NO_LEADS" });
    }

    const lead = raw[0];

    const { error: assignmentError } = await supabase
      .from("scraped_leads_assignments")
      .insert({
        scraped_lead_id: lead.id,
        employee_id,
        status: "pending"
      });

    if (assignmentError) {
      return res.json({ ok: false, error: assignmentError });
    }

    await supabase
      .from("scraped_leads")
      .update({ assigned_to: employee_id, status: "pending" })
      .eq("id", lead.id);

    const { data: hydrated, error: hydratedError } = await getAssignedPendingLead(employee_id);

    if (hydratedError) {
      return res.json({ ok: false, error: hydratedError });
    }

    if (!hydrated || hydrated.length === 0) {
      return res.json({
        ok: true,
        assignment_id: null,
        lead,
        mode: "fallback"
      });
    }

    return res.json({
      ok: true,
      assignment_id: hydrated[0].id,
      lead: hydrated[0].scraped_leads,
      mode: "fallback"
    });
  } catch (err) {
    return res.json({ ok: false, error: err.message });
  }
});

/* -------------------------------------------------------
   5) COMPLETE LEAD
-------------------------------------------------------- */
/* -------------------------------------------------------
   COMPLETE LEAD
-------------------------------------------------------- */
router.post("/complete-lead", async (req, res) => {
  const { assignment_id, mark_status } = req.body;

  try {
    const { data } = await supabase
      .from("scraped_leads_assignments")
      .update({
        status: mark_status,
        completed_at: new Date().toISOString()
      })
      .eq("id", assignment_id)
      .select("scraped_lead_id")
      .single();

    // 🔁 SKIP = FREE AGAIN
    if (mark_status === "skipped" && data?.scraped_lead_id) {
      await supabase
        .from("scraped_leads")
        .update({ assigned_to: null, status: "raw" })
        .eq("id", data.scraped_lead_id);
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.json({ ok: false, error: err.message });
  }
});


/* -------------------------------------------------------
   6) UPDATE LEAD DETAILS (scraped_leads)
-------------------------------------------------------- */
router.post("/update-scraped-lead", async (req, res) => {
  try {
    const {
      scraped_lead_id,
      survey_data,
      status,
      survey_completed_at
    } = req.body;

    if (!scraped_lead_id) {
      return res.status(400).json({ error: "scraped_lead_id required" });
    }

    const { error } = await supabase
      .from("scraped_lead_intents")
      .upsert({
        scraped_lead_id,
        survey_data,
        survey_completed_at: survey_completed_at || new Date().toISOString(),
        updated_at: new Date().toISOString()
      }, { onConflict: "scraped_lead_id" });

    if (error) {
      console.error("supabase upsert error", error);
      return res.status(500).json({ error: error.message });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("update-scraped-lead exception", err);
    return res.status(500).json({ error: "server error" });
  }
});
/* -------------------------------------------------------
   7) TIMELINE → ADD ENTRY
-------------------------------------------------------- */
router.post("/timeline/add", async (req, res) => {
    const { lead_id, event_text } = req.body;

    try {
        const { error } = await supabase
            .from("scraped_leads_timeline")
            .insert({
                lead_id,
                event_text,
                time: new Date().toISOString()
            });

        return error ? res.json({ ok: false, error }) : res.json({ ok: true });
    } catch (err) {
        return res.json({ ok: false, error: err.message });
    }
});

/* -------------------------------------------------------
   8) TIMELINE → LIST
-------------------------------------------------------- */
router.post("/timeline", async (req, res) => {
    const { lead_id } = req.body;

    try {
        const { data, error } = await supabase
            .from("scraped_leads_timeline")
            .select("*")
            .eq("lead_id", lead_id)
            .order("time", { ascending: false });

        return error ? res.json({ ok: false, error }) : res.json({ ok: true, timeline: data });
    } catch (err) {
        return res.json({ ok: false, error: err.message });
    }
});

/* -------------------------------------------------------
   9) FORWARD TO SALES TEAM
-------------------------------------------------------- */
router.post("/forward-sales", async (req, res) => {
  const { lead_id, source_department } = req.body;

  let salesDept = null;

  if (source_department === "tele_lead_domestic") {
    salesDept = "tele_sales_domestic";
  } else if (source_department === "tele_lead_international") {
    salesDept = "tele_sales_international";
  } else {
    return res.json({ ok: false, error: "Invalid source department" });
  }

  // 🔥 NO ORDER, NO ILIKE, NO SINGLE
  const { data: salesList, error } = await supabase
    .from("employees")
    .select("id, name, department")
    .eq("department", salesDept)
    .limit(1);

  if (error || !salesList || salesList.length === 0) {
    return res.json({ ok: false, error: "No sales employee available" });
  }

  const salesEmp = salesList[0];

  await supabase.from("sales_queue").insert({
    lead_id,
    assigned_to: salesEmp.id,
    status: "pending"
  });

  return res.json({
    ok: true,
    assigned_to: salesEmp.id,
    sales_department: salesDept
  });
});

// -------------------------------------------------------
// SALES: UPDATE STATUS
// -------------------------------------------------------
router.post("/sales/update-status", async (req, res) => {
  const { queue_id, status, notes } = req.body;

  await supabase
    .from("sales_queue")
    .update({
      status,
      notes,
      updated_at: new Date().toISOString()
    })
    .eq("id", queue_id);

  return res.json({ ok: true });
});
router.post("/sales/script", async (req, res) => {
  let category = (req.body.category || "universal")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");

  const { data } = await supabase
    .from("calling_scripts")
    .select("*")
    .eq("category", category)
    .maybeSingle();

  return res.json(
    data || { opening_script: "Hello, calling from Cloudora Sales Team…" }
  );
});


export default router;
