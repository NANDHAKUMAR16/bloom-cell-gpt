const fs = require("fs");
const pdfParse = require("pdf-parse");
const Anthropic = require("@anthropic-ai/sdk");

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});
const CLAUDE_MODEL = process.env.AI_MODEL || "claude-3-5-sonnet-20240620";

const METADATA_PROMPT = (text) => `
Extract only patient metadata from this lab report in JSON:
{
  "patientName": string | null,
  "age": string | null,
  "gender": string | null,
  "dateOfBirth": string | null,
  "reportGeneratedDate": string | null
}
<<<
${text}
>>>`;

// Normalization utilities
const normalizeName = (name) =>
  name
    ?.toLowerCase()
    .replace(/[^\w\s]/g, "")
    .split(/\s+/)
    .sort()
    .join(" ")
    .trim();

const normalizeGender = (g) => {
  const gender = g?.toLowerCase();
  if (gender === "m" || gender === "male") return "male";
  if (gender === "f" || gender === "female") return "female";
  return gender;
};

const normalizeDate = (d) => {
  if (!d) return null;
  const parsed = new Date(d);
  return isNaN(parsed) ? null : parsed.toISOString().split("T")[0];
};

const normalizeAge = (a) => {
  const n = parseInt(a);
  return isNaN(n) ? null : n;
};

const standardizeMetadata = (raw) => ({
  patientName: raw?.patientName ?? null,
  age: normalizeAge(raw?.age),
  gender: normalizeGender(raw?.gender),
  dateOfBirth: normalizeDate(raw?.dateOfBirth),
  reportGeneratedDate: normalizeDate(raw?.reportGeneratedDate),
});

const strictCompare = (meta1, meta2) => {
  const reasons = [];

  const name1 = normalizeName(meta1.patientName);
  const name2 = normalizeName(meta2.patientName);
  if (name1 !== name2) reasons.push("Name mismatch");

  if (meta1.gender !== meta2.gender) reasons.push("Gender mismatch");

  if (meta1.age !== null && meta2.age !== null) {
    if (meta1.age !== meta2.age) reasons.push("Age mismatch");
  } else {
    if (meta1.dateOfBirth !== meta2.dateOfBirth)
      reasons.push("Date of Birth mismatch");
  }

  return {
    passed: reasons.length === 0,
    reasons,
    normalized1: {
      name: name1,
      gender: meta1.gender,
      age: meta1.age,
      dob: meta1.dateOfBirth,
    },
    normalized2: {
      name: name2,
      gender: meta2.gender,
      age: meta2.age,
      dob: meta2.dateOfBirth,
    },
  };
};

// Extract PDF text
const extractText = async (file) => {
  const buffer = fs.readFileSync(file.path);
  const parsed = await pdfParse(buffer);
  return parsed.text;
};

// Claude API call
const callClaude = async (prompt) => {
  const response = await anthropic.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 1000,
    temperature: 0,
    messages: [{ role: "user", content: prompt }],
  });

  const content = response.content[0].text;
  const jsonMatch =
    content.match(/```json\s*([\s\S]*?)```/) || content.match(/({[\s\S]*})/);
  return JSON.parse(jsonMatch ? jsonMatch[1] : content);
};

// API controller for metadata checking
const checkMetadata = async (req, res) => {
  try {
    const files = req.files;
    if (!files || files.length === 0 || files.length > 2) {
      return res
        .status(400)
        .json({ success: false, message: "Upload 1 or 2 PDF files only." });
    }

    const texts = await Promise.all(files.map(extractText));
    const rawMetas = await Promise.all(
      texts.map((text) => callClaude(METADATA_PROMPT(text)))
    );
    const metas = rawMetas.map(standardizeMetadata);

    if (metas.length === 1) {
      return res.json({ success: true, metadata: metas[0] });
    }

    const result = strictCompare(metas[0], metas[1]);
    if (!result.passed) {
      return res.status(400).json({
        success: false,
        message: "Documents do not match.",
        reasons: result.reasons,
        meta1: metas[0],
        meta2: metas[1],
        normalized1: result.normalized1,
        normalized2: result.normalized2,
      });
    }

    res.json({
      success: true,
      message: "Documents matched successfully.",
      meta1: metas[0],
      meta2: metas[1],
      normalized1: result.normalized1,
      normalized2: result.normalized2,
    });
  } catch (err) {
    console.error("Metadata check failed:", err.message);
    res.status(500).json({ success: false, message: err.message });
  } finally {
    if (req.files) {
      req.files.forEach((f) => fs.existsSync(f.path) && fs.unlinkSync(f.path));
    }
  }
};

// Internal checker for route chaining
const checkMetadataInternal = async (req, res) => {
  try {
    const files = req.files;
    if (!files || files.length === 0 || files.length > 2) {
      res
        .status(400)
        .json({ success: false, message: "Upload 1 or 2 PDF files only." });
      return false;
    }

    const texts = await Promise.all(files.map(extractText));
    const rawMetas = await Promise.all(
      texts.map((text) => callClaude(METADATA_PROMPT(text)))
    );
    const metas = rawMetas.map(standardizeMetadata);

    if (metas.length === 1) return true;

    const result = strictCompare(metas[0], metas[1]);
    if (!result.passed) {
      res.status(400).json({
        success: false,
        message: "Documents do not match.",
        reasons: result.reasons,
        meta1: metas[0],
        meta2: metas[1],
        normalized1: result.normalized1,
        normalized2: result.normalized2,
      });
      return false;
    }

    return true;
  } catch (err) {
    console.error("Internal metadata check failed:", err.message);
    res.status(500).json({ success: false, message: err.message });
    return false;
  }
};

module.exports = { checkMetadata, checkMetadataInternal };
