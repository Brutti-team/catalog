import {expect,it} from "vitest";
import {classifyAiReferral} from "../src/lib/google-analytics";
it("recognizes only observed AI referrer hosts, not URL parameters or lookalikes",()=>{
 expect(classifyAiReferral("https://chatgpt.com/")).toBe("chatgpt");
 expect(classifyAiReferral("https://www.perplexity.ai/search?q=private")).toBe("perplexity");
 expect(classifyAiReferral("https://gemini.google.com/")).toBe("gemini");
 expect(classifyAiReferral("https://chatgpt.com.evil.test/")).toBe("");
 expect(classifyAiReferral("https://google.com/?ref=chatgpt.com")).toBe("");
 expect(classifyAiReferral("")).toBe("");
});
