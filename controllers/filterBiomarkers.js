const xlsx = require("xlsx");
const path = require("path");
const stringSimilarity = require("string-similarity");

// Load Excel sheet
const workbook = xlsx.readFile(
  path.join(__dirname, "..", "All_Descriptions_Completed.xlsx")
);
const sheet = workbook.Sheets[workbook.SheetNames[0]];
const rawData = xlsx.utils.sheet_to_json(sheet);

// Filter usable rows
const referenceData = rawData.filter(
  (r) => r && typeof r["Blood Test Marker"] === "string" && r["Gender"]
);

// Normalizer: removes parentheses, punctuation, lowercase
const normalize = (str) => {
  if (!str || typeof str !== "string") return "";
  return str
    .replace(/\([^)]*\)/g, "") // remove (Calc.), etc.
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gi, "")
    .trim();
};

// Find best Excel match
const findBestMatch = (inputName) => {
  const cleaned = normalize(inputName);
  if (!cleaned) return null;

  const candidates = referenceData
    .map((r) => r["Blood Test Marker"])
    .filter((n) => typeof n === "string");

  const result = stringSimilarity.findBestMatch(
    cleaned,
    candidates.map(normalize)
  );

  if (!result.bestMatch || result.bestMatch.rating < 0.6) return null;
  return referenceData[result.bestMatchIndex];
};

// Fully guarded gender parser
const safeToLower = (input) => {
  return typeof input === "string" ? input.toLowerCase() : null;
};

// Filter core
const filterBiomarkers = (biomarkers, genderRaw) => {
  if (!Array.isArray(biomarkers)) return [];

  const gender = safeToLower(genderRaw) || "male"; // Default fallback

  return biomarkers
    .map((item) => {
      if (
        !item ||
        typeof item.name !== "string" ||
        typeof item.value !== "string"
      )
        return null;

      const matched = findBestMatch(item.name);
      if (!matched || typeof matched["Blood Test Marker"] !== "string")
        return null;

      const value = parseFloat(item.value);
      if (isNaN(value)) return null;

      const refGender = safeToLower(matched["Gender"]);
      const genderUsed =
        refGender === "both" || refGender === gender
          ? gender
          : refGender || "male";


      return {
        name: item.name,
        value: item.value,
        gender_used: genderUsed,
        reference_data: {
          "Blood Test Marker": matched["Blood Test Marker"],
        },
      };
    })
    .filter(Boolean);
};

module.exports = { filterBiomarkers };
