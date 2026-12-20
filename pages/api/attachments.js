import { AttachmentError, attachmentAction, authenticate } from "../../utils/attachments.server.mjs";

export const config = { api: { bodyParser: { sizeLimit: "32kb" } } };

export default async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.status(405).json({ error: "Use POST." });
    }
    try {
        const context = await authenticate(req.headers.authorization);
        const result = await attachmentAction(context, req.body ?? {});
        return res.status(200).json(result);
    } catch (error) {
        if (error instanceof AttachmentError) return res.status(error.status).json({ error: error.message });
        if (error.message?.startsWith("Vercel Blob: OIDC is enabled for this project, but not for")) {
            console.warn("Vercel Blob denied OIDC access. Check the store's project connection environments.");
            const message = process.env.NODE_ENV === "development"
                ? "Enable Development in the Vercel Blob store’s project connection, then refresh your local environment."
                : "File storage is disabled for this deployment. Please contact the administrator.";
            return res.status(503).json({ error: message });
        }
        // Blob errors may contain private URLs. Keep them out of logs and responses.
        console.warn("Attachment operation failed.", error.constructor.name, error.code ?? "");
        return res.status(503).json({ error: "File sharing is temporarily unavailable. Please try again." });
    }
}
