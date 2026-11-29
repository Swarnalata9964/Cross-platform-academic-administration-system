/**
 * Safe Password Hashing Utility
 * Usage: node utils/hashPassword.js <plainPassword>
 */

const bcrypt = require("bcrypt");

const password = process.argv[2];

if (!password) {
    console.error("Usage: node utils/hashPassword.js <plainPassword>");
    process.exit(1);
}

const saltRounds = 10;

bcrypt.hash(password, saltRounds, (err, hash) => {
    if (err) {
        console.error("Error generating hash:", err.message);
        process.exit(1);
    }

    console.log("Bcrypt Hash Generated Successfully:");
    console.log(hash);
});
