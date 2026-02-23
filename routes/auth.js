const express = require("express");
const db = require("../db");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const router = express.Router();

/* MULTER CONFIG */
const storage = multer.diskStorage({
  destination: "./uploads/",
  filename: (req, file, cb) => {
    cb(null, Date.now() + "-" + file.originalname);
  },
});

const upload = multer({ storage });

router.post("/login", upload.single("user_image"), (req, res) => {
  const { email, password, live_image } = req.body;
  const ip = req.ip;

  db.query("SELECT * FROM users WHERE email=?", [email], async (err, result) => {
    if (err) return res.status(500).json({ msg: "Database error" });

    if (result.length === 0) {
      return res.status(404).json({ msg: "User not found" });
    }

    const user = result[0];

    /* CHECK LOCK */
    if (user.is_locked) {
      db.query(
        "INSERT INTO login_attempts(user_id, ip_address, status) VALUES (?, ?, ?)",
        [user.user_id, ip, "LOCKED"]
      );
      return res.status(403).json({ msg: "Account Locked 🚫" });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    /* WRONG PASSWORD */
    if (!isMatch) {
      const attempts = user.failed_attempts + 1;
      const lockAccount = attempts >= 4;

      db.query(
        "UPDATE users SET failed_attempts=?, is_locked=? WHERE user_id=?",
        [attempts, lockAccount, user.user_id]
      );

      db.query(
        "INSERT INTO login_attempts(user_id, ip_address, status) VALUES (?, ?, ?)",
        [user.user_id, ip, "FAILED"]
      );

      if (lockAccount) {
        return res.status(403).json({
          msg: "Account Locked after 4 failed attempts 🚫",
        });
      }

      return res.status(401).json({
        msg: `Wrong password ⚠ Attempts left: ${4 - attempts}`,
      });
    }

    /* SUCCESS LOGIN */

    db.query(
      "UPDATE users SET failed_attempts=0, is_locked=FALSE WHERE user_id=?",
      [user.user_id]
    );

    let imagePath = null;

    // FILE UPLOAD
    if (req.file) {
      imagePath = req.file.path;
    }

    // LIVE CAMERA IMAGE
    if (live_image) {
      const base64Data = live_image.replace(
        /^data:image\/png;base64,/,
        ""
      );

      const fileName = Date.now() + "-live.png";
      const filePath = path.join("uploads", fileName);

      fs.writeFileSync(filePath, base64Data, "base64");
      imagePath = filePath;
    }

    db.query(
      "INSERT INTO login_attempts(user_id, ip_address, status, user_image) VALUES (?, ?, ?, ?)",
      [user.user_id, ip, "SUCCESS", imagePath]
    );

    return res.json({ msg: "Login Successful ✅" });
  });
});

module.exports = router;