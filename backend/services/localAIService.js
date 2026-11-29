/**
 * Academic Administration System
 * Local AI Service (Ollama Client)
 *
 * Interfaces strictly with a local Ollama runtime over HTTP (http://127.0.0.1:11434).
 *
 * Guarantees:
 * - 100% Local Inference — Zero cloud network transmission
 * - Zero third-party cloud SDK dependencies
 * - Configurable model name and host via environment variables
 * - Graceful offline detection with clear prerequisites for the user
 * - Bounded inference timeout and token limits to protect host resources
 */

const http = require("http");
const url = require("url");

const DEFAULT_HOST = "http://127.0.0.1:11434";
const DEFAULT_MODEL = "qwen2.5:1.5b";

class LocalAIService {
    constructor() {
        this.host = (process.env.OLLAMA_HOST || DEFAULT_HOST).replace(/\/+$/, "");
        this.model = process.env.OLLAMA_MODEL || DEFAULT_MODEL;
        this.timeoutMs = parseInt(process.env.OLLAMA_TIMEOUT_MS, 10) || 30000;
    }

    /**
     * Check if the local Ollama service is online and inspect available models
     * @returns {Promise<{online: boolean, host: string, model: string, models: string[], message?: string}>}
     */
    async checkStatus() {
        try {
            const parsed = url.parse(`${this.host}/api/tags`);
            const data = await this._httpGet(parsed, 3000);
            const json = JSON.parse(data);
            const models = (json.models || []).map(m => m.name);
            const modelFound = models.some(m => m.startsWith(this.model) || m === this.model);

            return {
                online: true,
                host: this.host,
                configuredModel: this.model,
                modelAvailable: modelFound,
                availableModels: models,
                message: modelFound
                    ? `Local AI runtime is online with model '${this.model}'.`
                    : `Local AI runtime is online, but model '${this.model}' is not pulled yet. Available: [${models.join(", ")}].`
            };
        } catch (err) {
            return {
                online: false,
                host: this.host,
                configuredModel: this.model,
                modelAvailable: false,
                availableModels: [],
                message: `Local AI service is unreachable at ${this.host}. Ensure Ollama is installed and running ('ollama serve').`
            };
        }
    }

    /**
     * Send chat completion request to local Ollama API
     * @param {Array<{role: "system"|"user"|"assistant", content: string}>} messages
     * @param {Object} [options]
     * @returns {Promise<{content: string, model: string, totalDurationMs: number}>}
     */
    async chat(messages, options = {}) {
        const payload = JSON.stringify({
            model: options.model || this.model,
            messages,
            stream: false,
            options: {
                temperature: options.temperature !== undefined ? options.temperature : 0.2,
                top_p: options.top_p !== undefined ? options.top_p : 0.9,
                num_predict: options.maxTokens || 512
            }
        });

        const parsed = url.parse(`${this.host}/api/chat`);
        const startTime = Date.now();

        try {
            const responseData = await this._httpPost(parsed, payload, this.timeoutMs);
            const json = JSON.parse(responseData);

            if (json.error) {
                throw new Error(`Ollama model error: ${json.error}`);
            }

            const content = json.message?.content || "";
            const duration = Date.now() - startTime;

            return {
                success: true,
                content: content.trim(),
                model: json.model || this.model,
                totalDurationMs: duration
            };
        } catch (err) {
            console.error("[LOCAL AI ERROR] Chat request failed:", err.message);
            throw err;
        }
    }

    /**
     * Minimal HTTP GET helper
     */
    _httpGet(parsedUrl, timeout) {
        return new Promise((resolve, reject) => {
            const req = http.request({
                hostname: parsedUrl.hostname,
                port: parsedUrl.port || 11434,
                path: parsedUrl.path,
                method: "GET",
                timeout
            }, (res) => {
                let body = "";
                res.on("data", chunk => body += chunk);
                res.on("end", () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve(body);
                    } else {
                        reject(new Error(`HTTP ${res.statusCode}: ${body}`));
                    }
                });
            });

            req.on("error", reject);
            req.on("timeout", () => {
                req.destroy();
                reject(new Error(`Connection to ${parsedUrl.hostname}:${parsedUrl.port} timed out after ${timeout}ms`));
            });
            req.end();
        });
    }

    /**
     * Minimal HTTP POST helper
     */
    _httpPost(parsedUrl, data, timeout) {
        return new Promise((resolve, reject) => {
            const req = http.request({
                hostname: parsedUrl.hostname,
                port: parsedUrl.port || 11434,
                path: parsedUrl.path,
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(data)
                },
                timeout
            }, (res) => {
                let body = "";
                res.on("data", chunk => body += chunk);
                res.on("end", () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve(body);
                    } else {
                        reject(new Error(`HTTP ${res.statusCode}: ${body}`));
                    }
                });
            });

            req.on("error", reject);
            req.on("timeout", () => {
                req.destroy();
                reject(new Error(`Ollama inference timed out after ${timeout}ms`));
            });
            req.write(data);
            req.end();
        });
    }
}

module.exports = new LocalAIService();

