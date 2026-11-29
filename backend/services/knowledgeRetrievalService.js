/**
 * Academic Administration System
 * Knowledge Retrieval Service (RAG Engine)
 *
 * Scans verified institutional JSON documents in backend/knowledge/,
 * indexes article titles, tags, and content, and retrieves top-ranked
 * relevant passages to ground the AI Chatbot's responses.
 *
 * Guarantees:
 * - Zero static credentials, personal student records, or test accounts
 * - Deterministic relevance scoring
 * - Returns source document citations
 */

const fs = require("fs");
const path = require("path");

const KNOWLEDGE_DIR = path.resolve(__dirname, "../knowledge");

class KnowledgeRetrievalService {
    constructor() {
        this.articles = [];
        this.initialized = false;
        this.loadKnowledgeBase();
    }

    /**
     * Load all JSON files from backend/knowledge/
     */
    loadKnowledgeBase() {
        try {
            if (!fs.existsSync(KNOWLEDGE_DIR)) {
                console.warn(`[KNOWLEDGE] Directory not found: ${KNOWLEDGE_DIR}`);
                return;
            }

            const files = fs.readdirSync(KNOWLEDGE_DIR).filter(f => f.endsWith(".json"));
            this.articles = [];

            for (const file of files) {
                const filePath = path.join(KNOWLEDGE_DIR, file);
                try {
                    const raw = fs.readFileSync(filePath, "utf8");
                    const data = JSON.parse(raw);
                    if (data && Array.isArray(data.articles)) {
                        for (const article of data.articles) {
                            this.articles.push({
                                ...article,
                                category: data.category || "General Academic",
                                fileSource: file
                            });
                        }
                    }
                } catch (readErr) {
                    console.error(`[KNOWLEDGE ERROR] Failed to parse ${file}:`, readErr.message);
                }
            }

            this.initialized = true;
            console.log(`[KNOWLEDGE] Successfully indexed ${this.articles.length} verified articles from ${files.length} sources.`);
        } catch (err) {
            console.error("[KNOWLEDGE ERROR] Initialization failed:", err.message);
        }
    }

    /**
     * Normalize and tokenize text into clean search terms
     * @param {string} text
     * @returns {string[]}
     */
    tokenize(text) {
        if (!text || typeof text !== "string") return [];
        return text
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, " ")
            .split(/\s+/)
            .filter(term => term.length >= 2);
    }

    /**
     * Search knowledge base for articles relevant to user query
     * @param {string} query
     * @param {number} maxResults
     * @returns {Array<{id: string, title: string, content: string, source: string, score: number}>}
     */
    retrieve(query, maxResults = 3) {
        if (!this.initialized || this.articles.length === 0) {
            this.loadKnowledgeBase();
        }

        const queryTerms = this.tokenize(query);
        if (queryTerms.length === 0) return [];

        const scored = [];

        for (const article of this.articles) {
            let score = 0;

            const titleTerms = this.tokenize(article.title);
            const tagTerms = (article.tags || []).flatMap(t => this.tokenize(t));
            const summaryTerms = this.tokenize(article.summary || "");
            const contentTerms = this.tokenize(article.content || "");

            for (const q of queryTerms) {
                // Exact tag match: highest weight (+10)
                if (article.tags && article.tags.some(t => t.toLowerCase() === q || t.toLowerCase().includes(q))) {
                    score += 10;
                }

                // Title match: high weight (+5)
                if (titleTerms.includes(q)) {
                    score += 5;
                }

                // Summary match: medium weight (+3)
                if (summaryTerms.includes(q)) {
                    score += 3;
                }

                // Content occurrence: (+1)
                const contentOccurrences = contentTerms.filter(t => t === q).length;
                score += Math.min(contentOccurrences, 4);
            }

            if (score > 0) {
                scored.push({
                    id: article.id,
                    title: article.title,
                    summary: article.summary,
                    content: article.content,
                    source: article.source,
                    score
                });
            }
        }

        // Sort descending by score
        scored.sort((a, b) => b.score - a.score);

        return scored.slice(0, maxResults);
    }
}

// Export singleton instance
module.exports = new KnowledgeRetrievalService();

