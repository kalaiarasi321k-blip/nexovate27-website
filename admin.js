document.addEventListener("DOMContentLoaded", () => {
    const loginView = document.getElementById("loginView");
    const dashboardView = document.getElementById("dashboardView");
    const logoutBtn = document.getElementById("logoutBtn");
    const loginForm = document.getElementById("loginForm");
    const loginBtn = document.getElementById("loginBtn");
    const loginMessage = document.getElementById("loginMessage");

    const signedInUser = document.getElementById("signedInUser");
    const refreshBtn = document.getElementById("refreshBtn");
    const exportBtn = document.getElementById("exportBtn");
    const searchInput = document.getElementById("searchInput");
    const eventFilter = document.getElementById("eventFilter");
    const showingCount = document.getElementById("showingCount");
    const dashboardMessage = document.getElementById("dashboardMessage");
    const totalCount = document.getElementById("totalCount");
    const registrationsBody = document.getElementById("registrationsBody");

    let searchDebounceTimer = null;

    function setMessage(element, text, isError = false) {
        if (!element) {
            return;
        }
        element.textContent = text;
        element.classList.toggle("error", Boolean(isError));
    }

    function showLogin(message = "", isError = false) {
        loginView.classList.remove("hidden");
        dashboardView.classList.add("hidden");
        logoutBtn.classList.add("hidden");
        setMessage(loginMessage, message, isError);
    }

    function showDashboard(username) {
        loginView.classList.add("hidden");
        dashboardView.classList.remove("hidden");
        logoutBtn.classList.remove("hidden");
        signedInUser.textContent = username || "admin";
        setMessage(loginMessage, "");
    }

    function getFilterQueryString() {
        const params = new URLSearchParams();
        const q = searchInput.value.trim();
        const event = eventFilter.value.trim();

        if (q) {
            params.set("q", q);
        }
        if (event) {
            params.set("event", event);
        }

        const qs = params.toString();
        return qs ? `?${qs}` : "";
    }

    function renderEmptyRow(text) {
        registrationsBody.textContent = "";
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 10;
        td.className = "empty-row";
        td.textContent = text;
        tr.appendChild(td);
        registrationsBody.appendChild(tr);
    }

    function renderTable(rows) {
        if (!Array.isArray(rows) || rows.length === 0) {
            renderEmptyRow("No registrations match the current filters.");
            return;
        }

        const fragment = document.createDocumentFragment();

        for (const row of rows) {
            const tr = document.createElement("tr");

            const cells = [
                { value: row.registrationId, className: "id-cell" },
                { value: row.name },
                { value: row.teamName },
                { value: row.email },
                { value: row.phone, className: "nowrap" },
                { value: row.college },
                { value: row.department },
                { value: row.year, className: "nowrap" },
                { value: row.event, className: "nowrap" },
                { value: row.createdAt, className: "nowrap" }
            ];

            for (const cell of cells) {
                const td = document.createElement("td");
                if (cell.className) {
                    td.className = cell.className;
                }
                td.textContent = cell.value ?? "";
                tr.appendChild(td);
            }

            fragment.appendChild(tr);
        }

        registrationsBody.textContent = "";
        registrationsBody.appendChild(fragment);
    }

    function renderStats(stats) {
        if (!stats) {
            return;
        }

        totalCount.textContent = String(stats.total ?? 0);

        document.querySelectorAll("[data-event-count]").forEach(node => {
            const eventName = node.getAttribute("data-event-count");
            const count =
                stats.byEvent && Object.prototype.hasOwnProperty.call(stats.byEvent, eventName)
                    ? stats.byEvent[eventName]
                    : 0;
            node.textContent = String(count);
        });
    }

    async function loadRegistrations() {
        setMessage(dashboardMessage, "Loading...");

        try {
            const response = await fetch(`/api/admin/registrations${getFilterQueryString()}`, {
                credentials: "same-origin",
                cache: "no-store"
            });

            if (response.status === 401) {
                showLogin("Your session expired. Please sign in again.", true);
                return;
            }

            const data = await response.json();

            if (!response.ok || !data.success) {
                setMessage(dashboardMessage, data.message || "Failed to load registrations.", true);
                return;
            }

            renderStats(data.stats);
            renderTable(data.registrations);

            const count = data.registrations.length;
            showingCount.textContent =
                `Showing ${count} ${count === 1 ? "registration" : "registrations"}`;
            setMessage(dashboardMessage, "");
        } catch {
            setMessage(dashboardMessage, "Network error while loading registrations.", true);
        }
    }

    async function checkSession() {
        try {
            const response = await fetch("/api/admin/me", {
                credentials: "same-origin",
                cache: "no-store"
            });

            if (!response.ok) {
                showLogin();
                return;
            }

            const data = await response.json();
            if (data.authenticated) {
                showDashboard(data.username);
                await loadRegistrations();
            } else {
                showLogin();
            }
        } catch {
            showLogin("Unable to reach server. Make sure 'npm start' is running.", true);
        }
    }

    loginForm.addEventListener("submit", async event => {
        event.preventDefault();

        const username = document.getElementById("adminUsername").value.trim();
        const password = document.getElementById("adminPassword").value;

        if (!username || !password) {
            setMessage(loginMessage, "Please enter both username and password.", true);
            return;
        }

        loginBtn.disabled = true;
        loginBtn.textContent = "SIGNING IN...";
        setMessage(loginMessage, "");

        try {
            const response = await fetch("/api/admin/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({ username, password })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                setMessage(loginMessage, data.message || "Login failed.", true);
                return;
            }

            loginForm.reset();
            showDashboard(data.username);
            await loadRegistrations();
        } catch {
            setMessage(loginMessage, "Unable to connect to the server.", true);
        } finally {
            loginBtn.disabled = false;
            loginBtn.textContent = "SIGN IN ↗";
        }
    });

    logoutBtn.addEventListener("click", async () => {
        try {
            await fetch("/api/admin/logout", {
                method: "POST",
                credentials: "same-origin"
            });
        } finally {
            registrationsBody.textContent = "";
            searchInput.value = "";
            eventFilter.value = "";
            showLogin("You have been logged out.");
        }
    });

    refreshBtn.addEventListener("click", () => {
        loadRegistrations();
    });

    eventFilter.addEventListener("change", () => {
        loadRegistrations();
    });

    searchInput.addEventListener("input", () => {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
            loadRegistrations();
        }, 250);
    });

    exportBtn.addEventListener("click", () => {
        window.location.href = `/api/admin/registrations/export${getFilterQueryString()}`;
    });

    checkSession();
});
