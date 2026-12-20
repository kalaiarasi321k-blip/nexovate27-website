require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const {
    initDatabase,
    createRegistration,
    listRegistrations,
    getRegistrationStats,
    createAdminSession,
    getAdminSession,
    deleteAdminSession,
    closeDatabase
} = require("./db");
const { ALLOWED_EVENTS, validateRegistration } = require("./validation");
const { verifyPassword } = require("./scripts/hash-password");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = "nexovate_admin_session";
const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS) || 8;
const IS_PRODUCTION = process.env.NODE_ENV === "production";

app.disable("x-powered-by");

if (process.env.TRUST_PROXY === "1") {
    app.set("trust proxy", 1);
}

initDatabase();

app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com"],
                imgSrc: ["'self'", "data:"],
                connectSrc: ["'self'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'none'"]
            }
        },
        crossOriginEmbedderPolicy: false
    })
);

app.use(express.json({ limit: "16kb" }));

app.use((err, req, res, next) => {
    if (err && err.type === "entity.parse.failed") {
        return res.status(400).json({
            success: false,
            message: "Invalid JSON request body."
        });
    }

    if (err && err.type === "entity.too.large") {
        return res.status(413).json({
            success: false,
            message: "Request payload is too large."
        });
    }

    return next(err);
});

function parseCookies(cookieHeader) {
    const cookies = {};
    if (!cookieHeader || typeof cookieHeader !== "string") {
        return cookies;
    }

    for (const part of cookieHeader.split(";")) {
        const idx = part.indexOf("=");
        if (idx === -1) {
            continue;
        }
        const key = part.slice(0, idx).trim();
        const rawValue = part.slice(idx + 1).trim();
        if (!key) {
            continue;
        }
        try {
            cookies[key] = decodeURIComponent(rawValue);
        } catch {
            cookies[key] = rawValue;
        }
    }

    return cookies;
}

function safeEqualStrings(a, b) {
    const hashA = crypto.createHash("sha256").update(String(a)).digest();
    const hashB = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(hashA, hashB);
}

function setSessionCookie(res, token, expiresAtIso) {
    res.cookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: IS_PRODUCTION,
        path: "/",
        expires: new Date(expiresAtIso)
    });
}

function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: IS_PRODUCTION,
        path: "/"
    });
}

function requireAdminAuth(req, res, next) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const session = getAdminSession(token);

    if (!session) {
        return res.status(401).json({
            success: false,
            message: "Authentication required. Please log in."
        });
    }

    req.admin = session;
    req.adminToken = token;
    return next();
}

function escapeCsvCell(value) {
    let str = value === null || value === undefined ? "" : String(value);

    // Neutralize spreadsheet formula injection
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }

    if (/[",\n\r']/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }

    return str;
}

function buildRegistrationsCsv(rows) {
    const headers = [
        "Registration ID",
        "Name",
        "Team Name",
        "Email",
        "Phone",
        "Institute",
        "Department",
        "Year",
        "Event",
        "Registered At (UTC)"
    ];

    const lines = [headers.map(escapeCsvCell).join(",")];

    for (const row of rows) {
        lines.push(
            [
                row.registrationId,
                row.name,
                row.teamName,
                row.email,
                row.phone,
                row.college,
                row.department,
                row.year,
                row.event,
                row.createdAt
            ]
                .map(escapeCsvCell)
                .join(",")
        );
    }

    return `\uFEFF${lines.join("\r\n")}\r\n`;
}

const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many registration attempts. Please try again in a few minutes."
    }
});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many login attempts. Please wait 15 minutes and try again."
    }
});

// Explicit allowlist of public files so backend/db/.env files are never exposed
const PUBLIC_FILES = new Map([
    ["/", { file: "index.html", noStore: false }],
    ["/index.html", { file: "index.html", noStore: false }],
    ["/style.css", { file: "style.css", noStore: false }],
    ["/script.js", { file: "script.js", noStore: false }],
    ["/admin", { file: "admin.html", noStore: true }],
    ["/admin.html", { file: "admin.html", noStore: true }],
    ["/admin.css", { file: "admin.css", noStore: true }],
    ["/admin.js", { file: "admin.js", noStore: true }],
    ["/pdfs/paper-presentation.pdf", { file: "pdfs/paper-presentation.pdf", contentType: "application/pdf", inlineName: "paper-presentation.pdf" }],
    ["/pdfs/code-combat.pdf", { file: "pdfs/code-combat.pdf", contentType: "application/pdf", inlineName: "code-combat.pdf" }],
    ["/pdfs/ui-royale.pdf", { file: "pdfs/ui-royale.pdf", contentType: "application/pdf", inlineName: "ui-royale.pdf" }],
    ["/pdfs/ipl-auction.pdf", { file: "pdfs/ipl-auction.pdf", contentType: "application/pdf", inlineName: "ipl-auction.pdf" }],
    ["/pdfs/clever-quest.pdf", { file: "pdfs/clever-quest.pdf", contentType: "application/pdf", inlineName: "clever-quest.pdf" }],
    ["/pdfs/bluff-the-brain.pdf", { file: "pdfs/bluff-the-brain.pdf", contentType: "application/pdf", inlineName: "bluff-the-brain.pdf" }]
]);

for (const [routePath, config] of PUBLIC_FILES.entries()) {
    app.get(routePath, (req, res) => {
        if (config.noStore) {
            res.setHeader("Cache-Control", "no-store");
        }
        if (config.contentType) {
            res.setHeader("Content-Type", config.contentType);
        }
        if (config.inlineName) {
            res.setHeader("Content-Disposition", `inline; filename="${config.inlineName}"`);
        }
        res.sendFile(path.join(__dirname, config.file));
    });
}

// Public health check
app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
});

// Public registration endpoint
app.post("/api/register", registerLimiter, (req, res) => {
    const validation = validateRegistration(req.body);

    if (!validation.valid) {
        return res.status(400).json({
            success: false,
            message: validation.message,
            errors: validation.errors
        });
    }

    try {
        const saved = createRegistration(validation.data);

        return res.status(201).json({
            success: true,
            registrationId: saved.registrationId,
            event: validation.data.event,
            message: `Registration confirmed! Your NEXOVATE'27 ID is ${saved.registrationId}.`
        });
    } catch (err) {
        if (err && err.code === "DUPLICATE_REGISTRATION") {
            return res.status(409).json({
                success: false,
                message: err.message
            });
        }

        console.error("Registration error:", err);
        return res.status(500).json({
            success: false,
            message: "Unable to save your registration right now. Please try again."
        });
    }
});

// Admin authentication
app.post("/api/admin/login", loginLimiter, (req, res) => {
    const adminUsername = process.env.ADMIN_USERNAME || "";
    const adminPasswordHash = process.env.ADMIN_PASSWORD_HASH || "";

    if (!adminUsername || !adminPasswordHash) {
        return res.status(503).json({
            success: false,
            message:
                "Admin password is not configured yet. Run 'npm run hash-password' and set ADMIN_PASSWORD_HASH in your .env file."
        });
    }

    const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!username || !password) {
        return res.status(400).json({
            success: false,
            message: "Please enter both username and password."
        });
    }

    const userOk = safeEqualStrings(username, adminUsername);
    const passOk = verifyPassword(password, adminPasswordHash);

    if (!userOk || !passOk) {
        return res.status(401).json({
            success: false,
            message: "Invalid username or password."
        });
    }

    const session = createAdminSession(adminUsername, SESSION_TTL_HOURS);
    setSessionCookie(res, session.token, session.expiresAt);

    return res.json({
        success: true,
        username: adminUsername
    });
});

app.post("/api/admin/logout", (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
        deleteAdminSession(token);
    }
    clearSessionCookie(res);
    return res.json({ success: true });
});

app.get("/api/admin/me", requireAdminAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    return res.json({
        authenticated: true,
        username: req.admin.username
    });
});

app.get("/api/admin/registrations", requireAdminAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    const search = typeof req.query.q === "string" ? req.query.q : "";
    const event = typeof req.query.event === "string" ? req.query.event : "";

    const registrations = listRegistrations({ search, event });
    const stats = getRegistrationStats();

    return res.json({
        success: true,
        events: ALLOWED_EVENTS,
        stats,
        count: registrations.length,
        registrations
    });
});

app.get("/api/admin/registrations/export", requireAdminAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    const search = typeof req.query.q === "string" ? req.query.q : "";
    const event = typeof req.query.event === "string" ? req.query.event : "";

    const registrations = listRegistrations({ search, event });
    const csv = buildRegistrationsCsv(registrations);

    const safeEventSlug =
        event && ALLOWED_EVENTS.includes(event)
            ? `-${event.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
            : "";

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
        "Content-Disposition",
        `attachment; filename="nexovate27-registrations${safeEventSlug}.csv"`
    );
    return res.send(csv);
});

// 404 handler
app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
        return res.status(404).json({
            success: false,
            message: "API endpoint not found."
        });
    }
    return res.status(404).send("Not found");
});

// Generic error handler (never leaks stack traces)
app.use((err, req, res, next) => {
    console.error("Unhandled server error:", err);
    if (res.headersSent) {
        return next(err);
    }
    return res.status(500).json({
        success: false,
        message: "Internal server error."
    });
});

const server = app.listen(PORT, () => {
    console.log(`NEXOVATE'27 server running at http://localhost:${PORT}`);
    console.log(`Admin dashboard available at http://localhost:${PORT}/admin`);
    if (!process.env.ADMIN_PASSWORD_HASH) {
        console.warn(
            "Warning: ADMIN_PASSWORD_HASH is not set in .env. Run 'npm run hash-password' to enable admin login."
        );
    }
});

function shutdown() {
    server.close(() => {
        closeDatabase();
        process.exit(0);
    });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
