// ==================================================
// CLOUDORA GENIE
// JOB APPLICATION ENGINE
// ==================================================

document.addEventListener("DOMContentLoaded", function () {

    const form = document.getElementById("jobForm");

    if (!form) {
        console.error("Cloudora: Job form not found.");
        return;
    }


    // ==================================================
    // FORM SUBMISSION
    // ==================================================

    form.addEventListener("submit", async function (e) {

        e.preventDefault();

        hideAllErrors();


        // READ FORM VALUES

        const name = getValue("name");

        const phone = getValue("phone");

        const email = getValue("email");

        const city = getValue("city");

        const gender = getValue("gender");

        const dob = getValue("dob");

        const department = getValue("department");

        const jobType = getValue("jobType");

        const shift = getValue("shift");

        const country = getValue("country");

        const experience = getValue("experience");

        const skills = getValue("skills");

        const languages = getValue("languages");

        const why = getValue("why");

        const applyEmployee =
            document.getElementById("applyEmployee").checked;


        // ==================================================
        // VALIDATION
        // ==================================================

        if (name.length < 3) {
            return showErr("err-name");
        }


        if (!/^[0-9]{10}$/.test(phone)) {
            return showErr("err-phone");
        }


        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return showErr("err-email");
        }


        if (!city) {
            return showErr("err-city");
        }


        if (!gender) {
            return showErr("err-gender");
        }


        if (!dob) {
            return showErr("err-dob");
        }


        if (!department) {
            return showErr("err-dept");
        }


        if (!jobType) {
            return showErr("err-jobType");
        }


        if (!shift) {
            return showErr("err-shift");
        }


        if (!country) {
            return showErr("err-country");
        }


        if (
            experience === "" ||
            Number(experience) < 0 ||
            !Number.isFinite(Number(experience))
        ) {
            return showErr("err-exp");
        }


        if (!skills) {
            return showErr("err-skills");
        }


        if (!languages) {
            return showErr("err-lang");
        }


        const wordCount = why
            .split(/\s+/)
            .filter(Boolean)
            .length;

        if (wordCount < 5) {
            return showErr("err-why");
        }


        // ==================================================
        // BACKEND PAYLOAD
        // EXISTING FIELD NAMES PRESERVED
        // ==================================================

        const payload = {

            name,

            phone,

            email,

            city,

            gender,

            dob,

            department,

            jobType,

            shift,

            country,

            experience,

            skills,

            languages,

            why,

            apply_for_employee: applyEmployee

        };


        console.log(
            "CLOUDORA APPLICATION PAYLOAD:",
            payload
        );


        // ==================================================
        // BACKEND CONNECTION
        // ==================================================

        if (
            typeof CONFIG === "undefined" ||
            !CONFIG.BACKEND
        ) {

            alert("Backend configuration not loaded.");

            console.error("CONFIG.BACKEND missing");

            return;

        }


        const submitBtn = form.querySelector(
            'button[type="submit"]'
        );


        const originalText = submitBtn.textContent;


        submitBtn.disabled = true;

        submitBtn.textContent = "Submitting Application...";


        try {

            const response = await fetch(

                `${CONFIG.BACKEND}/api/job/apply`,

                {

                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(payload)

                }

            );


            // RESPONSE HANDLING

            const responseText = await response.text();

            let out;

            try {

                out = JSON.parse(responseText);

            } catch {

                throw new Error(
                    "Backend returned an invalid response."
                );

            }


            console.log(
                "CLOUDORA BACKEND RESPONSE:",
                out
            );


            if (!response.ok || !out.ok) {

                throw new Error(
                    out.error ||
                    `Server error (${response.status})`
                );

            }


            // CHECK LEAD UID

            if (!out.lead || !out.lead.lead_uid) {

                throw new Error(
                    "Application response is missing Lead UID."
                );

            }


            // SUCCESS

            alert(
                "Your application has been submitted successfully!"
            );


            // AGREEMENT REDIRECT

            window.location.href =

                "./agreement.html?lead=" +

                encodeURIComponent(out.lead.lead_uid);


        }

        catch (error) {

            console.error(
                "CLOUDORA JOB APPLICATION ERROR:",
                error
            );


            alert(
                "Application Error:\n" +
                error.message
            );


            submitBtn.disabled = false;

            submitBtn.textContent = originalText;

        }

    });

});


// ==================================================
// HELPER FUNCTIONS
// ==================================================


function getValue(id) {

    const element = document.getElementById(id);

    if (!element) {

        console.error("Missing form element:", id);

        return "";

    }

    return element.value.trim();

}


// ==================================================
// ERROR HANDLING
// ==================================================


function showErr(id) {

    hideAllErrors();

    const element = document.getElementById(id);

    if (element) {

        element.style.display = "block";

        element.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });

    }

}


function hideAllErrors() {

    document.querySelectorAll(".error-label")

        .forEach(function (element) {

            element.style.display = "none";

        });

}
