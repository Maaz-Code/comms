import { Button } from "@chakra-ui/react";
import { sendEmailVerification, signOut } from "firebase/auth";
import { Mail, MailCheck, MailWarning } from "lucide-react";
import { useState } from "react";
import { auth } from "../firebaseconfig";

export default function VerifyEmail({ user }) {
    const [busy, setBusy] = useState("");
    const [sent, setSent] = useState(false);
    const [error, setError] = useState("");

    async function handleAction(action) {
        setBusy(action);
        setError("");
        try {
            if (action === "send") {
                await sendEmailVerification(user);
                setSent(true);
            } else if (action === "check") {
                // Refresh Firestore's claims before the session gate sees the updated profile.
                await user.getIdToken(true);
                await user.reload();
                if (!user.emailVerified) setError("Open the link in your email, then check again.");
            } else {
                await signOut(auth);
            }
        } catch (err) {
            setError(err.code === "auth/too-many-requests"
                ? "Too many attempts. Wait a few minutes and try again."
                : "Couldn’t complete that request. Check your connection and try again.");
        } finally {
            setBusy("");
        }
    }

    let Icon = Mail;
    let heading = "Verify your email";
    if (!user.email) {
        Icon = MailWarning;
        heading = "Email required";
    } else if (sent) {
        Icon = MailCheck;
        heading = "Check your inbox";
    }

    return (
        <>
            <div className="auth-heading">
                <Icon className="auth-icon" aria-hidden="true" />
                <h1>{heading}</h1>
                {user.email ? (
                    <p role="status">
                        {sent ? "Open the link we sent to " : "To open your chats, request a verification link for "}
                        <strong>{user.email}</strong>{sent ? ", then return here to continue." : "."}
                    </p>
                ) : (
                    <p>Your account didn’t provide an email address. Sign out and try again with email access enabled or use another account.</p>
                )}
            </div>
            {user.email && (
                <>
                    <Button className={sent ? "auth-secondary" : "auth-primary"}
                        onClick={() => handleAction("send")} disabled={!!busy} loading={busy === "send"}>
                        {sent ? "Resend verification email" : "Send verification email"}
                    </Button>
                    <Button className={sent ? "auth-primary" : "auth-secondary"}
                        onClick={() => handleAction("check")} disabled={!!busy} loading={busy === "check"}>
                        I’ve verified my email
                    </Button>
                </>
            )}
            <Button className={user.email ? "auth-quiet" : "auth-primary"} onClick={() => handleAction("signOut")}
                disabled={!!busy} loading={busy === "signOut"}>
                Sign out
            </Button>
            {error && <p role="alert">{error}</p>}
        </>
    );
}
