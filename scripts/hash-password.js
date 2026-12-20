const crypto = require("node:crypto");
const readline = require("node:readline");

const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

function hashPassword(password) {
    if (typeof password !== "string" || password.length === 0) {
        throw new Error("Password must be a non-empty string.");
    }

    const salt = crypto.randomBytes(SALT_BYTES).toString("hex");
    const derivedKey = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
    return `scrypt:${salt}:${derivedKey}`;
}

function verifyPassword(password, storedHash) {
    if (typeof password !== "string" || typeof storedHash !== "string") {
        return false;
    }

    const parts = storedHash.split(":");
    if (parts.length !== 3 || parts[0] !== "scrypt") {
        return false;
    }

    const [, salt, originalHex] = parts;
    if (!salt || !/^[0-9a-f]+$/i.test(originalHex)) {
        return false;
    }

    const originalBuf = Buffer.from(originalHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, originalBuf.length);

    if (originalBuf.length !== derivedBuf.length) {
        return false;
    }

    return crypto.timingSafeEqual(originalBuf, derivedBuf);
}

function promptHidden(promptText) {
    return new Promise((resolve, reject) => {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
            terminal: true
        });

        let hidden = false;
        const originalWrite = rl._writeToOutput.bind(rl);
        rl._writeToOutput = function writeOutput(stringToWrite) {
            if (hidden) {
                if (stringToWrite.includes("\n") || stringToWrite.includes("\r")) {
                    originalWrite("\n");
                }
                return;
            }
            originalWrite(stringToWrite);
        };

        rl.on("SIGINT", () => {
            rl.close();
            reject(new Error("Cancelled."));
        });

        rl.question(promptText, answer => {
            hidden = false;
            rl.close();
            resolve(answer);
        });

        hidden = true;
    });
}

async function readPasswordFromStdin() {
    if (process.stdin.isTTY) {
        const first = await promptHidden("Enter new admin password (min 8 characters): ");
        const second = await promptHidden("Confirm new admin password: ");

        if (first !== second) {
            throw new Error("Passwords do not match.");
        }

        return first;
    }

    const chunks = [];
    for await (const chunk of process.stdin) {
        chunks.push(chunk);
    }

    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

async function main() {
    try {
        const password = await readPasswordFromStdin();

        if (!password || password.length < 8) {
            console.error("Error: Admin password must be at least 8 characters long.");
            process.exitCode = 1;
            return;
        }

        const hash = hashPassword(password);
        console.log("\nCopy this line into your .env file:\n");
        console.log(`ADMIN_PASSWORD_HASH=${hash}\n`);
    } catch (err) {
        console.error(`Error: ${err.message}`);
        process.exitCode = 1;
    }
}

if (require.main === module) {
    main();
}

module.exports = {
    hashPassword,
    verifyPassword
};
