// Shared with every agent site: a check for personal data in outgoing JSON. It runs in the
// visitor's browser, stores nothing, and cannot see this site's page or vault.
import { inspectJson } from "../js/firewall.js";
export function registerActions(actions) {
  actions.register({
    name: "inspect_outbound_json", effect: "read", availability: "bridge", callerOrigins: ["*"],
    description: "Look over a piece of JSON that is about to be sent somewhere and name anything that looks personal: emails, phones, account or policy numbers, names, passwords, exact amounts. Sends nothing.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: 8000, description: "The JSON text to look over." } }, required: ["json"], additionalProperties: false },
    execute: ({ json }) => { const found = inspectJson(json); return { looks_personal: found, clean: !found.length, limit: "Pattern matching only. Clean does not prove it is safe." }; },
  });
}
