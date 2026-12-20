
document.addEventListener("DOMContentLoaded", () => {

    // =====================================
    // MOBILE NAVIGATION
    // =====================================

    const menuButton = document.querySelector(".menu");
    const nav = document.querySelector(".nav");

    if (menuButton && nav) {

        menuButton.addEventListener("click", () => {

            const isOpen = nav.classList.toggle("open");

            menuButton.setAttribute("aria-expanded", String(isOpen));
            menuButton.textContent = isOpen ? "×" : "☰";

        });

        nav.querySelectorAll("a").forEach(link => {

            link.addEventListener("click", () => {

                nav.classList.remove("open");
                menuButton.setAttribute("aria-expanded", "false");
                menuButton.textContent = "☰";

            });

        });

    }


    // =====================================
    // SCROLL REVEAL ANIMATIONS
    // =====================================

    const revealItems = document.querySelectorAll(
        ".vision-layout, " +
        ".vision-bottom, " +
        ".event-card, " +
        ".tracks-heading, " +
        ".event-category-heading, " +
        ".creative-head, " +
        ".gallery-tile, " +
        ".info-row, " +
        ".register-content"
    );

    if ("IntersectionObserver" in window) {

        const observer = new IntersectionObserver(entries => {

            entries.forEach(entry => {

                if (entry.isIntersecting) {

                    entry.target.classList.add("visible");
                    observer.unobserve(entry.target);

                }

            });

        }, {
            threshold: 0.12
        });

        revealItems.forEach(item => {

            item.classList.add("reveal");
            observer.observe(item);

        });

    }


    // =====================================
    // REGISTRATION POPUP
    // =====================================

    const registrationOverlay =
        document.getElementById("registrationOverlay");

    const modalClose =
        document.getElementById("modalClose");

    const registrationForm =
        document.getElementById("registrationForm");

    const eventChoice =
        document.getElementById("eventChoice");

    const formMessage =
        document.getElementById("formMessage");

    const nameInput =
        document.getElementById("studentName");


    // OPEN POPUP

    function openRegistration(selectedEvent = "") {

        if (!registrationOverlay || !registrationForm) {
            return;
        }

        registrationForm.reset();

        if (formMessage) {
            formMessage.textContent = "";
            formMessage.classList.remove("error", "success");
        }

        if (eventChoice) {
            eventChoice.value = selectedEvent;
        }

        registrationOverlay.classList.add("show");
        document.body.classList.add("modal-open");

        setTimeout(() => {

            if (nameInput) {
                nameInput.focus();
            }

        }, 300);

    }


    // CLOSE POPUP

    function closeRegistration() {

        if (!registrationOverlay) {
            return;
        }

        registrationOverlay.classList.remove("show");
        document.body.classList.remove("modal-open");

    }


    // EVENT CARD BUTTONS

    document.querySelectorAll(".event-register").forEach(button => {

        button.addEventListener("click", () => {

            const selectedEvent = button.dataset.event || "";

            openRegistration(selectedEvent);

        });

    });


    // MAIN REGISTRATION BUTTONS

    document.querySelectorAll(".open-registration").forEach(button => {

        button.addEventListener("click", () => {

            openRegistration();

        });

    });


    // CLOSE BUTTON

    if (modalClose) {

        modalClose.addEventListener("click", closeRegistration);

    }


    // CLOSE WHEN CLICKING OUTSIDE

    if (registrationOverlay) {

        registrationOverlay.addEventListener("click", event => {

            if (event.target === registrationOverlay) {

                closeRegistration();

            }

        });

    }


    // ESCAPE KEY

    document.addEventListener("keydown", event => {

        if (
            event.key === "Escape" &&
            registrationOverlay &&
            registrationOverlay.classList.contains("show")
        ) {

            closeRegistration();

        }

    });


    // =====================================
    // REGISTRATION FORM VALIDATION
    // =====================================

    const submitBtn =
        registrationForm ? registrationForm.querySelector(".submit-btn") : null;
    const defaultSubmitText =
        submitBtn ? submitBtn.textContent.trim() : "SUBMIT REGISTRATION ↗";

    if (registrationForm) {

        registrationForm.addEventListener("submit", async event => {

            event.preventDefault();

            if (!registrationForm.checkValidity()) {

                registrationForm.reportValidity();
                return;

            }

            const formData = new FormData(registrationForm);

            const registrationDetails = {

                name: formData.get("name"),
                teamName: formData.get("teamName"),
                email: formData.get("email"),
                phone: formData.get("phone"),
                college: formData.get("college"),
                department: formData.get("department"),
                year: formData.get("year"),
                event: formData.get("event")

            };

            if (formMessage) {

                formMessage.textContent = "";
                formMessage.classList.remove("error", "success");

            }

            if (submitBtn) {

                submitBtn.disabled = true;
                submitBtn.textContent = "SUBMITTING...";

            }

            try {

                const response = await fetch("/api/register", {

                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(registrationDetails)

                });

                const result = await response.json();

                if (!response.ok || !result.success) {

                    if (formMessage) {

                        formMessage.classList.add("error");
                        formMessage.textContent =
                            result.message ||
                            "Unable to submit registration. Please check your details and try again.";

                    }

                    return;

                }

                if (formMessage) {

                    formMessage.classList.add("success");
                    formMessage.textContent =
                        `Thank you, ${registrationDetails.name}! ` +
                        `Your registration for ${result.event || registrationDetails.event} is confirmed. ` +
                        `Your unique NEXOVATE'27 ID is ${result.registrationId}. ` +
                        `Please save this ID for event reference.`;

                }

                registrationForm.reset();

            } catch {

                if (formMessage) {

                    formMessage.classList.add("error");
                    formMessage.textContent =
                        "Could not reach the registration server. Please check your connection and try again.";

                }

            } finally {

                if (submitBtn) {

                    submitBtn.disabled = false;
                    submitBtn.textContent = defaultSubmitText;

                }

            }

        });

    }


    // =====================================
    // FOOTER / WEBSITE READY
    // =====================================

    console.log("NEXOVATE'27 Website Loaded Successfully!");

});
