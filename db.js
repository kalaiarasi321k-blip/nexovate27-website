const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { ALLOWED_EVENTS } = require("./validation");

let dbInstance = null;

function resolveDbPath() {
    const configured = process.env.DB_PATH || "./data/nexovate.db";
    return path.isAbsolute(configured)
        ? configured
        : path.resolve(__dirname, configured);
}

function initDatabase() {
    if (dbInstance) {
        return dbInstance;
    }

    const dbPath = resolveDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });

    const db = new DatabaseSync(dbPath);
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS registrations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            registration_id TEXT UNIQUE,
            name TEXT NOT NULL,
            team_name TEXT NOT NULL,
            email TEXT NOT NULL,
            phone TEXT NOT NULL,
            college TEXT NOT NULL,
            department TEXT NOT NULL,
            year TEXT NOT NULL,
            event TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_email_event
            ON registrations (LOWER(email), event);

        CREATE TABLE IF NOT EXISTS admin_sessions (
            token_hash TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            expires_at TEXT NOT NULL
        );
    `);

    dbInstance = db;
    return dbInstance;
}

function formatRegistrationId(rowId) {
    return `NEXO27-${String(rowId).padStart(4, "0")}`;
}

function hashSessionToken(rawToken) {
    return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function createRegistration(details) {
    const db = initDatabase();

    const insertStmt = db.prepare(`
        INSERT INTO registrations (
            registration_id,
            name,
            team_name,
            email,
            phone,
            college,
            department,
            year,
            event
        ) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const updateIdStmt = db.prepare(`
        UPDATE registrations
        SET registration_id = ?
        WHERE id = ?
    `);

    db.exec("BEGIN IMMEDIATE");
    try {
        const result = insertStmt.run(
            details.name,
            details.teamName,
            details.email,
            details.phone,
            details.college,
            details.department,
            details.year,
            details.event
        );

        const rowId = Number(result.lastInsertRowid);
        const registrationId = formatRegistrationId(rowId);

        updateIdStmt.run(registrationId, rowId);
        db.exec("COMMIT");

        return {
            id: rowId,
            registrationId
        };
    } catch (err) {
        try {
            db.exec("ROLLBACK");
        } catch {
            // Transaction may already be rolled back by SQLite
        }

        const isUniqueConstraint =
            err &&
            typeof err.message === "string" &&
            err.message.toUpperCase().includes("UNIQUE CONSTRAINT");

        if (isUniqueConstraint) {
            const duplicateError = new Error(
                "This email address is already registered for the selected event."
            );
            duplicateError.code = "DUPLICATE_REGISTRATION";
            throw duplicateError;
        }

        throw err;
    }
}

function listRegistrations({ search = "", event = "" } = {}) {
    const db = initDatabase();

    const conditions = [];
    const params = [];

    const trimmedEvent = typeof event === "string" ? event.trim() : "";
    if (trimmedEvent && ALLOWED_EVENTS.includes(trimmedEvent)) {
        conditions.push("event = ?");
        params.push(trimmedEvent);
    }

    const trimmedSearch = typeof search === "string" ? search.trim() : "";
    if (trimmedSearch) {
        const likePattern = `%${trimmedSearch.replace(/[%_\\]/g, "\\$&")}%`;
        conditions.push(`(
            registration_id LIKE ? ESCAPE '\\' OR
            name LIKE ? ESCAPE '\\' OR
            team_name LIKE ? ESCAPE '\\' OR
            email LIKE ? ESCAPE '\\' OR
            phone LIKE ? ESCAPE '\\' OR
            college LIKE ? ESCAPE '\\' OR
            department LIKE ? ESCAPE '\\'
        )`);
        params.push(
            likePattern,
            likePattern,
            likePattern,
            likePattern,
            likePattern,
            likePattern,
            likePattern
        );
    }

    const whereClause =
        conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const stmt = db.prepare(`
        SELECT
            registration_id AS registrationId,
            name,
            team_name AS teamName,
            email,
            phone,
            college,
            department,
            year,
            event,
            created_at AS createdAt
        FROM registrations
        ${whereClause}
        ORDER BY id DESC
    `);

    return stmt.all(...params);
}

function getRegistrationStats() {
    const db = initDatabase();

    const totalRow = db.prepare("SELECT COUNT(*) AS count FROM registrations").get();
    const eventRows = db.prepare(`
        SELECT event, COUNT(*) AS count
        FROM registrations
        GROUP BY event
    `).all();

    const byEvent = {};
    for (const eventName of ALLOWED_EVENTS) {
        byEvent[eventName] = 0;
    }
    for (const row of eventRows) {
        byEvent[row.event] = Number(row.count);
    }

    return {
        total: Number(totalRow ? totalRow.count : 0),
        byEvent
    };
}

function deleteExpiredSessions() {
    const db = initDatabase();
    const nowIso = new Date().toISOString();
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").run(nowIso);
}

function createAdminSession(username, ttlHours = 8) {
    const db = initDatabase();
    deleteExpiredSessions();

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashSessionToken(rawToken);
    const createdAt = new Date().toISOString();
    const safeTtlHours = Number.isFinite(ttlHours) && ttlHours > 0 ? ttlHours : 8;
    const expiresAt = new Date(Date.now() + safeTtlHours * 60 * 60 * 1000).toISOString();

    db.prepare(`
        INSERT INTO admin_sessions (token_hash, username, created_at, expires_at)
        VALUES (?, ?, ?, ?)
    `).run(tokenHash, username, createdAt, expiresAt);

    return {
        token: rawToken,
        expiresAt
    };
}

function getAdminSession(rawToken) {
    if (typeof rawToken !== "string" || !rawToken) {
        return null;
    }

    const db = initDatabase();
    const tokenHash = hashSessionToken(rawToken);
    const row = db.prepare(`
        SELECT token_hash, username, expires_at
        FROM admin_sessions
        WHERE token_hash = ?
    `).get(tokenHash);

    if (!row) {
        return null;
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
        db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(tokenHash);
        return null;
    }

    return {
        username: row.username,
        expiresAt: row.expires_at
    };
}

function deleteAdminSession(rawToken) {
    if (typeof rawToken !== "string" || !rawToken) {
        return;
    }

    const db = initDatabase();
    const tokenHash = hashSessionToken(rawToken);
    db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(tokenHash);
}

function closeDatabase() {
    if (dbInstance) {
        dbInstance.close();
        dbInstance = null;
    }
}

module.exports = {
    initDatabase,
    createRegistration,
    listRegistrations,
    getRegistrationStats,
    createAdminSession,
    getAdminSession,
    deleteAdminSession,
    deleteExpiredSessions,
    closeDatabase,
    resolveDbPath
};
