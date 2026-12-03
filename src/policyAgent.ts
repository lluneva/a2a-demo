import { readFile } from "node:fs/promises";
import { PDFParse } from "pdf-parse";
import { llm, MODEL, serveAgent } from "./common.js";

const SYSTEM_PROMPT =
  "You are an expert insurance agent designed to assist with coverage queries. " +
  "Use the provided documents to answer questions about insurance policies. " +
  'If the information is not available in the documents, respond with "I don\'t know".';

const PDF_PATH = new URL("../data/2026AnthemgHIPSBC.pdf", import.meta.url);

let policyText: Promise<string> | undefined;
function loadPolicyText() {
  policyText ??= (async () => {
    const parser = new PDFParse({ data: await readFile(PDF_PATH) });
    const { text } = await parser.getText();
    await parser.destroy();
    return text;
  })();
  return policyText;
}

serveAgent({
  name: "PolicyAgent",
  description: "Answers insurance coverage questions from the 2026 benefits summary PDF.",
  skills: [
    {
      id: "policy-coverage",
      name: "Policy coverage",
      description: "Answers questions about plan coverage, deductibles and costs.",
      tags: ["insurance", "policy"],
      examples: ["What is my deductible?", "Is physical therapy covered?"],
    },
  ],
  port: Number(process.env.POLICY_PORT ?? 8002),
  handler: async (prompt) => {
    const res = await llm.chat.completions.create({
      model: MODEL,
      temperature: 0,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "system", content: `Policy document text to consult when answering:\n${await loadPolicyText()}` },
        { role: "user", content: prompt },
      ],
    });
    return res.choices[0].message.content || "I don't know";
  },
});
