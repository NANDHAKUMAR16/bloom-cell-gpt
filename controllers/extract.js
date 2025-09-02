const fs = require("fs");
const pdfParse = require("pdf-parse");
const { OpenAI } = require("openai");
const { filterBiomarkers } = require("./filterBiomarkers");
const e = require("express");

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const AI_MODEL = process.env.AI_MODEL || "gpt-4o";

const STRUCTURED_EXTRACTION_PROMPT = (text) => `
You are a highly accurate clinical lab report extractor.
Extract patient metadata and a complete list of biomarkers from the clinical lab report.

Rules:
- Output valid JSON with keys: metadata and biomarkers.
- Metadata: patientName, age, gender, dateOfBirth, reportGeneratedDate.
- Biomarkers: name (required), group, unit, value.
- Set any missing fields to null.
- Output must be raw JSON only. Do not include Markdown, headings, or explanations.

SOURCE REPORT:
<<<
${text}
>>>`;

const extractText = async (file) => {
  const buffer = fs.readFileSync(file.path);
  const parsed = await pdfParse(buffer);
  return parsed.text;
};

const callOpenAI = async (messages) => {
  const res = await openai.chat.completions.create({
    model: AI_MODEL,
    messages,
    temperature: 0.2,
    max_tokens: 8192,
  });

  const content = res.choices[0].message.content;
  const jsonMatch =
    content.match(/```json\s*([\s\S]*?)```/) || content.match(/({[\s\S]*})/);
  return JSON.parse(jsonMatch ? jsonMatch[1] : content);
};

const extractReport = async (req, res) => {
  try {
    const files = req.files;
    if (!files || files.length === 0 || files.length > 2) {
      return res
        .status(400)
        .json({ success: false, message: "Upload 1 or 2 PDF files only." });
    }

    const results = [];

    // Extract each PDF individually
    for (const file of files) {
      const text = await extractText(file);
      const prompt = STRUCTURED_EXTRACTION_PROMPT(text);
      const { metadata, biomarkers } = await callOpenAI([
        { role: "user", content: prompt },
      ]);
      results.push({ metadata, biomarkers });
    }

    // Apply Excel-based filtering independently
    const evaluated1 = filterBiomarkers(results[0]?.biomarkers || []);
    const evaluated2 = results[1]
      ? filterBiomarkers(results[1].biomarkers || [])
      : [];

    res.json({
      success: true,
      obtained: {
        eval1: evaluated1.length + "/" + results[0].biomarkers.length,
        eval2: evaluated2.length + "/" + results[1]?.biomarkers.length,
      },
      evaluated1,
      evaluated2,
    });
  } catch (err) {
    console.error("Extraction failed:", err.message);
    res.status(500).json({ success: false, message: err.message });
  } finally {
    if (req.files) {
      req.files.forEach((f) => fs.existsSync(f.path) && fs.unlinkSync(f.path));
    }
  }
};

module.exports = { extractReport };
