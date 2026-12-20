const ALLOWED_YEARS = [
    "1st Year",
    "2nd Year",
    "3rd Year",
    "4th Year",
    "Other"
];

const ALLOWED_EVENTS = [
    "Paper Presentation",
    "Code Combat",
    "UI Royale",
    "IPL Auction",
    "Clever Quest",
    "Bluff The Brain"
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[0-9]{10}$/;

function cleanString(value) {
    if (typeof value !== "string") {
        return "";
    }

    return value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().replace(/\s+/g, " ");
}

function validateRegistration(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return {
            valid: false,
            errors: { form: "Invalid registration payload." },
            message: "Invalid registration data submitted."
        };
    }

    const data = {
        name: cleanString(payload.name),
        teamName: cleanString(payload.teamName),
        email: cleanString(payload.email).toLowerCase(),
        phone: cleanString(payload.phone),
        college: cleanString(payload.college),
        department: cleanString(payload.department),
        year: cleanString(payload.year),
        event: cleanString(payload.event)
    };

    const errors = {};

    if (data.name.length < 2 || data.name.length > 100) {
        errors.name = "Please enter your full name (2 to 100 characters).";
    }

    if (data.teamName.length < 2 || data.teamName.length > 100) {
        errors.teamName = "Please enter a team name (2 to 100 characters).";
    }

    if (!EMAIL_PATTERN.test(data.email) || data.email.length > 150) {
        errors.email = "Please enter a valid email address.";
    }

    if (!PHONE_PATTERN.test(data.phone)) {
        errors.phone = "Please enter a valid 10-digit mobile number.";
    }

    if (data.college.length < 2 || data.college.length > 150) {
        errors.college = "Please enter your institute name (2 to 150 characters).";
    }

    if (data.department.length < 2 || data.department.length > 100) {
        errors.department = "Please enter your department (2 to 100 characters).";
    }

    if (!ALLOWED_YEARS.includes(data.year)) {
        errors.year = "Please select a valid year of study.";
    }

    if (!ALLOWED_EVENTS.includes(data.event)) {
        errors.event = "Please select a valid event.";
    }

    const errorMessages = Object.values(errors);

    if (errorMessages.length > 0) {
        return {
            valid: false,
            errors,
            message: errorMessages[0]
        };
    }

    return {
        valid: true,
        data,
        errors: {},
        message: ""
    };
}

module.exports = {
    ALLOWED_YEARS,
    ALLOWED_EVENTS,
    validateRegistration
};
