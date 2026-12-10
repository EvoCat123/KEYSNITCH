import { Finding, FindingCategory, Severity } from "./types";

export interface SecretSignature {
  id: string;
  name: string;
  provider: string;
  regex: RegExp;
  severity: Severity;
  points: number;
  impact: string;
  buildFixPrompt: (source: string, masked: string) => string;
}

const PLACEHOLDER_HINTS = [
  "your_api_key",
  "your-api-key",
  "your_key",
  "example",
  "placeholder",
  "dummy",
  "replace_me",
  "insert_here",
  "xxxxxxxx",
  "00000000",
  "12345678",
  "test_key_here",
  "sk-proj-xxxx",
  "sk-ant-xxxx",
  "sk_live_xxxx",
  "demo_key",
  "fake_key",
];

function decodeBase64UrlToUtf8(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);

  if (typeof globalThis.atob === "function") {
    const bin = globalThis.atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, "base64").toString("utf8");
}

export function isLikelyPlaceholder(match: string): boolean {
  const lower = match.toLowerCase();
  if (PLACEHOLDER_HINTS.some((hint) => lower.includes(hint))) return true;
  const alnum = match.replace(/[^a-zA-Z0-9]/g, "");
  const uniqueChars = new Set(alnum).size;
  if (uniqueChars < 6) return true;
  return false;
}

export function redactSecret(raw: string): string {
  if (raw.length <= 10) return "••••••••";
  const prefix = raw.slice(0, Math.min(8, Math.floor(raw.length / 4)));
  const suffix = raw.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

export function extractLineSnippet(
  content: string,
  index: number,
  matchRaw: string
): { line: number; snippet: string } {
  const before = content.slice(0, index);
  const line = before.split("\n").length;
  const lineStart = content.lastIndexOf("\n", index) + 1;
  let lineEnd = content.indexOf("\n", index + matchRaw.length);
  if (lineEnd === -1) lineEnd = content.length;

  let rawLine = content.slice(lineStart, lineEnd);
  if (rawLine.length > 160) {
    const relPos = index - lineStart;
    const start = Math.max(0, relPos - 48);
    const end = Math.min(rawLine.length, relPos + matchRaw.length + 48);
    rawLine = `${start > 0 ? "…" : ""}${rawLine.slice(start, end)}${end < rawLine.length ? "…" : ""}`;
  }

  const masked = redactSecret(matchRaw);
  const safeSnippet = rawLine.split(matchRaw).join(masked).trim();
  return { line, snippet: safeSnippet };
}

export const SECRET_SIGNATURES: SecretSignature[] = [
  {
    id: "openai-key",
    name: "Exposed OpenAI API Key",
    provider: "OpenAI",
    regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g,
    severity: "critical",
    points: 35,
    impact:
      "Anyone can open DevTools, copy this OpenAI key in 5 seconds, and drain your API balance or trigger your hard billing cap.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the exposed OpenAI API key (${masked}) found in "${source}". Never expose OpenAI keys in client-side code or NEXT_PUBLIC_/VITE_ env vars. Move all OpenAI calls into a server-side API route (e.g. /api/ai) reading process.env.OPENAI_API_KEY, add IP rate limiting, and revoke the compromised key in platform.openai.com immediately.`,
  },
  {
    id: "anthropic-key",
    name: "Exposed Anthropic Claude API Key",
    provider: "Anthropic",
    regex: /\bsk-ant-(?:api03|admin01)-[A-Za-z0-9_-]{24,}\b/g,
    severity: "critical",
    points: 35,
    impact:
      "An attacker can pull your Anthropic key straight from the bundle and run high-cost Claude calls on your billing account.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the exposed Anthropic API key (${masked}) from "${source}". Proxy all Claude requests through a server-side API route reading process.env.ANTHROPIC_API_KEY, add rate limiting, and revoke the leaked key in console.anthropic.com.`,
  },
  {
    id: "stripe-live-key",
    name: "Exposed Stripe Live Secret Key",
    provider: "Stripe",
    regex: /\b(?:sk|rk)_live_[0-9a-zA-Z]{20,}\b/g,
    severity: "critical",
    points: 40,
    impact:
      "CATASTROPHIC: A live Stripe secret key lets attackers read customer payment data, issue refunds, or hijack subscriptions.",
    buildFixPrompt: (source, masked) =>
      `CRITICAL SECURITY FIX: Immediately remove the Stripe live secret key (${masked}) from "${source}". Only publishable keys (pk_live_*) belong on the client. Move all Stripe SDK calls to server-side endpoints using process.env.STRIPE_SECRET_KEY and roll the key in the Stripe Dashboard right now.`,
  },
  {
    id: "aws-access-key",
    name: "Exposed AWS Access Key ID",
    provider: "AWS",
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    severity: "critical",
    points: 35,
    impact:
      "Automated scrapers hunt public JS and GitHub for AWS keys within minutes to spin up cloud miners or access private S3 buckets.",
    buildFixPrompt: (source, masked) =>
      `CRITICAL SECURITY FIX: Remove hardcoded AWS Access Key (${masked}) from "${source}". Use server-side environment variables or IAM roles instead of client credentials, and immediately deactivate this key in AWS IAM.`,
  },
  {
    id: "google-api-key",
    name: "Exposed Google / Gemini API Key",
    provider: "Google Cloud / Gemini",
    regex: /\bAIzaSy[0-9A-Za-z_-]{33}\b/g,
    severity: "high",
    points: 22,
    impact:
      "If unrestricted in Google Cloud Console, anyone can copy this key to bill Gemini, Maps, or Firebase calls directly to your account.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: A Google/Gemini API key (${masked}) is exposed in "${source}". If this is a Gemini AI key, move it strictly to a server-side route via process.env.GEMINI_API_KEY. If it is a public Firebase/Maps key, lock it down in Google Cloud Console with strict HTTP referrer & API restrictions.`,
  },
  {
    id: "github-pat",
    name: "Exposed GitHub Personal Access Token",
    provider: "GitHub",
    regex: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,})\b/g,
    severity: "critical",
    points: 35,
    impact:
      "An exposed GitHub token can grant read/write access to your private repositories, secrets, and CI/CD workflows.",
    buildFixPrompt: (source, masked) =>
      `CRITICAL SECURITY FIX: Remove the GitHub token (${masked}) from "${source}". Revoke it immediately at github.com/settings/tokens and load tokens strictly from server-side environment variables.`,
  },
  {
    id: "groq-key",
    name: "Exposed Groq API Key",
    provider: "Groq",
    regex: /\bgsk_[A-Za-z0-9]{32,}\b/g,
    severity: "critical",
    points: 30,
    impact:
      "Attackers can steal this Groq key and exhaust your inference quota or paid tier instantly.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the exposed Groq API key (${masked}) from "${source}". Move Groq calls behind a server-side API route reading process.env.GROQ_API_KEY with rate limiting, and rotate the key in console.groq.com.`,
  },
  {
    id: "xai-key",
    name: "Exposed xAI / Grok API Key",
    provider: "xAI",
    regex: /\bxai-[A-Za-z0-9]{32,}\b/g,
    severity: "critical",
    points: 30,
    impact:
      "Anyone inspecting your app can extract this xAI key and bill Grok API usage directly to your account.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the xAI key (${masked}) from "${source}". Move calls server-side using process.env.XAI_API_KEY and rotate the key in console.x.ai.`,
  },
  {
    id: "resend-key",
    name: "Exposed Resend Email API Key",
    provider: "Resend",
    regex: /\bre_[A-Za-z0-9_]{24,}\b/g,
    severity: "critical",
    points: 30,
    impact:
      "Attackers can hijack your Resend key to send phishing/spam emails from your verified domain and destroy your email reputation.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the Resend API key (${masked}) from "${source}". Only send emails from a server-side endpoint using process.env.RESEND_API_KEY, and revoke the exposed key.`,
  },
  {
    id: "huggingface-key",
    name: "Exposed Hugging Face Access Token",
    provider: "Hugging Face",
    regex: /\bhf_[A-Za-z0-9]{24,}\b/g,
    severity: "high",
    points: 25,
    impact:
      "Leaks access to your Hugging Face inference endpoints, private models, and datasets.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the Hugging Face token (${masked}) from "${source}". Move inference calls server-side using process.env.HF_TOKEN and regenerate the token.`,
  },
  {
    id: "replicate-key",
    name: "Exposed Replicate API Token",
    provider: "Replicate",
    regex: /\br8_[A-Za-z0-9]{24,}\b/g,
    severity: "critical",
    points: 30,
    impact:
      "GPU model inference on Replicate bills per second—a leaked token can burn hundreds of dollars in minutes.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the Replicate API token (${masked}) from "${source}". Proxy predictions through a backend API route using process.env.REPLICATE_API_TOKEN with strict rate limiting, and rotate the token.`,
  },
  {
    id: "openrouter-key",
    name: "Exposed OpenRouter API Key",
    provider: "OpenRouter",
    regex: /\bsk-or-v1-[a-f0-9]{48,}\b/g,
    severity: "critical",
    points: 35,
    impact:
      "Anyone can copy this OpenRouter key and burn through your prepaid credits across every frontier model.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the OpenRouter API key (${masked}) from "${source}". Proxy requests through a server-side route using process.env.OPENROUTER_API_KEY with rate limiting, and revoke the leaked key at openrouter.ai/keys.`,
  },
  {
    id: "elevenlabs-key",
    name: "Exposed ElevenLabs API Key",
    provider: "ElevenLabs",
    regex: /\bsk_[a-f0-9]{40,}\b/g,
    severity: "high",
    points: 25,
    impact:
      "Exposes your ElevenLabs character quota and private cloned voices to unauthorized requests.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the ElevenLabs key (${masked}) from "${source}". Move text-to-speech calls to a server-side endpoint using process.env.ELEVENLABS_API_KEY and rotate the key.`,
  },
  {
    id: "slack-webhook",
    name: "Exposed Slack Token or Webhook",
    provider: "Slack",
    regex:
      /\b(?:xox[baprs]-[0-9A-Za-z-]{16,}|https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+)\b/g,
    severity: "high",
    points: 24,
    impact:
      "Anyone can spam your internal Slack channels or read private workspace messages if a bot token is exposed.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the exposed Slack credential/webhook (${masked}) from "${source}". Trigger webhooks strictly from the server via process.env.SLACK_WEBHOOK_URL and rotate it.`,
  },
  {
    id: "discord-webhook",
    name: "Exposed Discord Webhook URL",
    provider: "Discord",
    regex:
      /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/[0-9]{17,20}\/[A-Za-z0-9_-]{40,}/g,
    severity: "medium",
    points: 14,
    impact:
      "Anyone can hijack this webhook URL to spam or spoof notifications in your Discord server.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the public Discord webhook (${masked}) from "${source}". Move webhook dispatch to a server-side endpoint using process.env.DISCORD_WEBHOOK_URL and regenerate the webhook.`,
  },
  {
    id: "sendgrid-key",
    name: "Exposed SendGrid API Key",
    provider: "SendGrid",
    regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}\b/g,
    severity: "critical",
    points: 32,
    impact:
      "Exposes your SendGrid account to mass spam sending and domain blacklisting.",
    buildFixPrompt: (source, masked) =>
      `SECURITY FIX: Remove the SendGrid key (${masked}) from "${source}". Move email calls to the backend using process.env.SENDGRID_API_KEY and revoke the leaked key.`,
  },
  {
    id: "db-connection-string",
    name: "Exposed Database Connection String",
    provider: "Database",
    regex:
      /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^:\s"'`]+:[^@\s"'`]{4,}@[^\s"'`]+/gi,
    severity: "critical",
    points: 40,
    impact:
      "Full database credentials are exposed in plaintext—anyone can read, modify, or wipe your entire production database.",
    buildFixPrompt: (source, masked) =>
      `CRITICAL SECURITY FIX: Remove the hardcoded database connection string (${masked}) from "${source}". Load DATABASE_URL strictly from server-side environment variables, add .env to .gitignore, and rotate your database password immediately.`,
  },
  {
    id: "private-key-block",
    name: "Exposed Private Cryptographic Key",
    provider: "TLS / SSH",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    severity: "critical",
    points: 40,
    impact:
      "A raw private key block is embedded in accessible code, allowing impersonation or full decryption of signed tokens.",
    buildFixPrompt: (source) =>
      `CRITICAL SECURITY FIX: Remove the raw private key block from "${source}". Store private keys in a secret manager or server-only env var, scrub it from Git history, and generate a fresh keypair immediately.`,
  },
];

/**
 * Decodes JWT payloads safely (works in both Node and browser) and flags
 * Supabase `service_role` keys specifically without false-flagging public anon keys.
 */
export function scanSupabaseServiceRoleJWTs(
  content: string,
  source: string
): Finding[] {
  const findings: Finding[] = [];
  const jwtRegex =
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
  const seen = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = jwtRegex.exec(content)) !== null) {
    const token = match[0];
    if (seen.has(token)) continue;
    seen.add(token);

    try {
      const payloadB64 = token.split(".")[1];
      const decoded = decodeBase64UrlToUtf8(payloadB64);
      const json = JSON.parse(decoded);

      if (json?.role === "service_role") {
        const masked = redactSecret(token);
        const { line, snippet } = extractLineSnippet(
          content,
          match.index,
          token
        );
        findings.push({
          id: `supabase-service-role-${findings.length + 1}`,
          title: "Exposed Supabase service_role Master Key",
          severity: "critical",
          category: "secret",
          source,
          line,
          snippet,
          maskedSecret: masked,
          impact:
            "CATASTROPHIC: A Supabase service_role JWT bypasses ALL Row-Level Security (RLS). Anyone with this token owns your entire database.",
          fixPrompt: `CRITICAL SECURITY FIX: Remove the Supabase service_role key (${masked}) from "${source}". Client code must ONLY ever use NEXT_PUBLIC_SUPABASE_ANON_KEY with strict Row-Level Security policies enabled. Keep SUPABASE_SERVICE_ROLE_KEY strictly on server-side admin routes and rotate your Supabase JWT secret immediately.`,
          pointsDeducted: 40,
        });
      }
    } catch {
      // Not a decodable JSON JWT payload
    }
  }

  return findings;
}

export function scanContentForSecrets(
  content: string,
  source: string,
  seenKeys: Set<string>
): Finding[] {
  const findings: Finding[] = [];

  for (const sig of SECRET_SIGNATURES) {
    sig.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = sig.regex.exec(content)) !== null) {
      const raw = match[0];
      if (isLikelyPlaceholder(raw)) continue;

      const dedupeKey = `${sig.id}:${raw}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const masked = redactSecret(raw);
      const { line, snippet } = extractLineSnippet(content, match.index, raw);

      findings.push({
        id: `${sig.id}-${seenKeys.size}`,
        title: sig.name,
        severity: sig.severity,
        category: "secret",
        source,
        line,
        snippet,
        maskedSecret: masked,
        impact: sig.impact,
        fixPrompt: sig.buildFixPrompt(source, masked),
        pointsDeducted: sig.points,
      });
    }
  }

  const supaFindings = scanSupabaseServiceRoleJWTs(content, source);
  for (const f of supaFindings) {
    const dedupeKey = `supa:${f.maskedSecret}`;
    if (!seenKeys.has(dedupeKey)) {
      seenKeys.add(dedupeKey);
      findings.push(f);
    }
  }

  return findings;
}

export interface CodePatternRule {
  id: string;
  title: string;
  severity: Severity;
  category: FindingCategory;
  regex: RegExp;
  points: number;
  impact: string;
  fixPrompt: (source: string) => string;
}

export const CODE_VULN_RULES: CodePatternRule[] = [
  {
    id: "dangerously-allow-browser",
    title: "dangerouslyAllowBrowser: true Enabled in Client SDK",
    severity: "critical",
    category: "secret",
    regex: /dangerouslyAllowBrowser\s*:\s*true/g,
    points: 30,
    impact:
      "Explicitly enables calling OpenAI/Anthropic directly from the user's browser, which exposes your API key to every visitor.",
    fixPrompt: (source) =>
      `CRITICAL SECURITY FIX: Remove dangerouslyAllowBrowser: true in "${source}" and move the AI SDK instantiation into a server-side API route or Server Action using a server-only env var.`,
  },
  {
    id: "public-env-secret",
    title: "Secret Exposed via NEXT_PUBLIC_ / VITE_ Prefix",
    severity: "critical",
    category: "secret",
    regex:
      /\b(?:NEXT_PUBLIC|VITE|REACT_APP)_[A-Z0-9_]*(?:SECRET|PRIVATE|SERVICE_ROLE|OPENAI_API_KEY|ANTHROPIC_API_KEY|STRIPE_SECRET|DB_PASS|DATABASE_URL)\b/g,
    points: 28,
    impact:
      "Any variable prefixed with NEXT_PUBLIC_ or VITE_ is compiled straight into public browser JavaScript where anyone can read it.",
    fixPrompt: (source) =>
      `SECURITY FIX: Rename the sensitive NEXT_PUBLIC_/VITE_ env variable in "${source}" to strip the public prefix, and move its usage into a server-only API route or Server Action.`,
  },
  {
    id: "xss-dangerous-html",
    title: "Unsanitized dangerouslySetInnerHTML / innerHTML Sink",
    severity: "high",
    category: "code",
    regex: /\b(?:dangerouslySetInnerHTML\s*=|\.innerHTML\s*=)/g,
    points: 16,
    impact:
      "Injecting unsanitized HTML opens Cross-Site Scripting (XSS), letting attackers steal user sessions and cookies.",
    fixPrompt: (source) =>
      `SECURITY FIX: Audit dangerouslySetInnerHTML / innerHTML in "${source}". Replace it with safe JSX rendering, or sanitize HTML strictly with DOMPurify before rendering.`,
  },
  {
    id: "eval-exec",
    title: "Dynamic Code Execution via eval() or new Function()",
    severity: "high",
    category: "code",
    regex: /\b(?:eval\s*\(|new\s+Function\s*\()/g,
    points: 18,
    impact:
      "eval() and new Function() can turn untrusted input into arbitrary JavaScript execution inside your app or server.",
    fixPrompt: (source) =>
      `SECURITY FIX: Remove eval() / new Function() in "${source}" and replace it with safe JSON.parse() or explicit logic.`,
  },
  {
    id: "wildcard-cors",
    title: "Overly Permissive Wildcard CORS (origin: '*')",
    severity: "medium",
    category: "headers",
    regex:
      /(?:Access-Control-Allow-Origin['"`]\s*[:,]\s*['"`]\*['"`]|origin\s*:\s*['"`]\*['"`])/g,
    points: 10,
    impact:
      "Allowing every origin ('*') lets third-party sites silently call your backend API routes from other tabs.",
    fixPrompt: (source) =>
      `SECURITY FIX: Restrict CORS in "${source}" from wildcard "*" to an explicit allowlist of your own production domain(s).`,
  },
  {
    id: "sql-interpolation",
    title: "Potential SQL Injection via Template Interpolation",
    severity: "critical",
    category: "code",
    regex: /`[^`]*(?:SELECT|INSERT|UPDATE|DELETE)\s+[^`]*\$\{[^}]+\}[^`]*`/gi,
    points: 26,
    impact:
      "Interpolating user variables directly into SQL strings lets attackers bypass auth or dump your entire database.",
    fixPrompt: (source) =>
      `SECURITY FIX: Replace string-interpolated SQL queries in "${source}" with parameterized queries ($1, $2) or a safe query builder/ORM (Prisma, Drizzle, Supabase client).`,
  },
  {
    id: "localhost-leftover",
    title: "Hardcoded localhost URL Found in Code",
    severity: "low",
    category: "hygiene",
    regex: /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{2,5})?/g,
    points: 5,
    impact:
      "Hardcoded localhost endpoints silently break API calls for real users once deployed to production.",
    fixPrompt: (source) =>
      `LAUNCH FIX: Replace hardcoded localhost URLs in "${source}" with relative paths (e.g. "/api/...") or process.env.NEXT_PUBLIC_SITE_URL.`,
  },
];

export function scanCodePatterns(
  content: string,
  source: string,
  isApiRoute: boolean,
  seenRules: Set<string>
): Finding[] {
  const findings: Finding[] = [];

  for (const rule of CODE_VULN_RULES) {
    rule.regex.lastIndex = 0;
    const match = rule.regex.exec(content);
    if (!match) continue;

    const dedupeKey = `${rule.id}:${source}`;
    if (seenRules.has(dedupeKey)) continue;
    seenRules.add(dedupeKey);

    const { line, snippet } = extractLineSnippet(
      content,
      match.index,
      match[0]
    );
    findings.push({
      id: `${rule.id}-${seenRules.size}`,
      title: rule.title,
      severity: rule.severity,
      category: rule.category,
      source,
      line,
      snippet,
      impact: rule.impact,
      fixPrompt: rule.fixPrompt(source),
      pointsDeducted: rule.points,
    });
  }

  if (isApiRoute) {
    const callsPaidAI =
      /(?:openai|anthropic|groq|@google\/generative-ai|replicate|openrouter|generateText|streamText|chat\.completions)/i.test(
        content
      );
    const hasProtection =
      /(?:ratelimit|rateLimit|upstash|getSession|auth\(|getServerSession|verifyToken|currentUser|checkRateLimit|x-forwarded-for)/i.test(
        content
      );

    if (callsPaidAI && !hasProtection) {
      const dedupeKey = `unprotected-ai-route:${source}`;
      if (!seenRules.has(dedupeKey)) {
        seenRules.add(dedupeKey);
        findings.push({
          id: `unprotected-ai-route-${seenRules.size}`,
          title: "Unprotected AI API Route (No Rate Limit or Auth)",
          severity: "high",
          category: "code",
          source,
          impact:
            "Anyone can curl this endpoint in a loop and rack up hundreds of dollars in LLM API charges overnight.",
          fixPrompt: `SECURITY FIX: Add IP-based rate limiting (e.g. Upstash Ratelimit or an in-memory sliding window) and/or authentication + max input length validation to "${source}" before calling the LLM API.`,
          pointsDeducted: 20,
        });
      }
    }
  }

  return findings;
}
