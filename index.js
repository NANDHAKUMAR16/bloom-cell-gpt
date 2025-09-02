require("dotenv").config();
const express = require("express");
const multer = require("multer");
const cors = require("cors");

const checkController = require("./controllers/checkMetadata");
const extractController = require("./controllers/extract");

const app = express();
app.use(cors());
app.use(express.json());
  
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 25 * 1024 * 1024 },
});

const uploadMiddleware = (req, res, next) => {
  upload.array("documents", 2)(req, res, function (err) {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next();
  });
};

// Route: /extractReport
app.post(
  "/extractReport",
  uploadMiddleware,
  async (req, res, next) => {
    const passed = await checkController.checkMetadataInternal(req, res);
    if (passed) next();
  },
  extractController.extractReport
);

app.use("/", (req, res) => res.send("Server Running"));
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
