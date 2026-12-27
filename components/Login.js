import { Box, Button, Center, Flex, Stack, Text, useMediaQuery } from "@chakra-ui/react";
import { GithubAuthProvider, GoogleAuthProvider, linkWithCredential, signInWithPopup, signOut } from "firebase/auth";
import { motion, useIsPresent } from "framer-motion";
import { Check, CheckCheck, Link2, MessageSquare, MessageSquareMore, Zap } from "lucide-react";
import Head from "next/head";
import Image from "next/image";
import { useState } from "react";
import { auth } from "../firebaseconfig";
import { toaster } from "../utils/toasters";
import VerifyEmail from "./VerifyEmail";

const signInErrors = {
    "auth/popup-blocked": "Allow pop-ups for this site, then try signing in again.",
    "auth/popup-closed-by-user": "The sign-in window was closed. Try again when you’re ready.",
    "auth/network-request-failed": "Check your internet connection and try again.",
    "auth/unauthorized-domain": "Sign-in is unavailable on this domain.",
    "auth/account-exists-with-different-credential": "This email already has an account. Sign in with your original provider.",
};

function openSignInPopup(name) {
    const provider = name === "GitHub" ? new GithubAuthProvider() : new GoogleAuthProvider();
    if (name === "GitHub") provider.addScope("user:email");
    else provider.setCustomParameters({ prompt: "select_account" });
    return signInWithPopup(auth, provider);
}

function MessageTile({ busy }) {
    const present = useIsPresent();

    return (
        <Box className="message-tile" data-state={!present ? "success" : busy ? "busy" : "idle"}
            bgColor="#B9D0EC" w="fit-content" p={7} mb={4} rounded="3xl" aria-hidden="true">
            <MessageSquare className="message-outline" size={108} color="#1E293B" />
            <div className="message-content">
                {!present ? (
                    <Check size={46} strokeWidth={3} color="black" />
                ) : busy ? (
                    <span className="typing-dots"><i /><i /><i /></span>
                ) : (
                    <>
                        <span className="typing-dots login-typing-dots"><i /><i /><i /></span>
                        <Image className="google-preview" src="/auth/google.svg" alt="" width={36} height={36} />
                        <Image className="github-preview" src="/auth/github.svg" alt="" width={36} height={36} />
                    </>
                )}
            </div>
        </Box>
    );
}

function ProviderButtons({ busy, onSignIn }) {
    return (
        <>
            <MessageTile busy={busy} />
            <Stack className="sign-in-buttons" w="14rem" maxW="full" gap="0.625rem">
                {["Google", "GitHub"].map(name => (
                    <Button key={name} className={name === "Google" ? "auth-primary" : "auth-github"}
                        onClick={() => onSignIn(name)} disabled={!!busy}
                        loading={busy === name} loadingText="Signing in…">
                        <Image src={`/auth/${name.toLowerCase()}.svg`} alt="" width={20} height={20} />
                        Sign in with {name}
                    </Button>
                ))}
            </Stack>
        </>
    );
}

function LinkAccount({ email, busy, onLink, onCancel }) {
    return (
        <>
            <div className="auth-heading">
                <Link2 className="auth-icon" aria-hidden="true" />
                <h1>Link your accounts</h1>
                <p>Sign in with Google as <strong>{email}</strong> to use GitHub with your existing chats.</p>
            </div>
            <Button className="auth-primary" onClick={onLink} loading={!!busy} loadingText="Linking…">
                <Image src="/auth/google.svg" alt="" width={20} height={20} />
                Link GitHub with Google
            </Button>
            <Button className="auth-quiet auth-cancel" disabled={!!busy} onClick={onCancel}>
                Cancel
            </Button>
        </>
    );
}

function SignIn({ sessionError, setLinking }) {
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [pending, setPending] = useState(null);
    const [needsSignOut, setNeedsSignOut] = useState(false);

    async function endLinkAttempt() {
        try {
            await signOut(auth);
            setNeedsSignOut(false);
            setLinking(false);
        } catch {
            setNeedsSignOut(true);
            setError("Couldn’t sign out of Google. Sign out before trying again.");
        }
    }

    async function signIn(name) {
        setBusy(name);
        setError("");
        try {
            const { user } = await openSignInPopup(name);
            if (user.email && user.emailVerified) {
                toaster.success({ title: "Signed in" });
            }
        } catch (err) {
            if (name === "GitHub" && err.code === "auth/account-exists-with-different-credential") {
                const credential = GithubAuthProvider.credentialFromError(err);
                const email = err.customData?.email;
                if (credential && email) {
                    setPending({ credential, email });
                    return;
                }
            }
            const fallback = err.code === "auth/operation-not-allowed"
                ? `${name} sign-in isn’t enabled yet.`
                : `Couldn’t sign in with ${name}. Please try again.`;
            setError(signInErrors[err.code] ?? fallback);
        } finally {
            setBusy("");
        }
    }

    async function linkGitHub() {
        setBusy("Google");
        setLinking(true);
        let googleUser;
        try {
            googleUser = (await openSignInPopup("Google")).user;
            if (googleUser.email?.toLowerCase() !== pending.email.toLowerCase()) {
                setError("That Google account has a different email. Try GitHub again and select the matching account.");
                await endLinkAttempt();
                return;
            }
            await linkWithCredential(googleUser, pending.credential);
            setLinking(false);
            toaster.success({ title: "GitHub linked to your account" });
        } catch (err) {
            setError(signInErrors[err.code] ?? "Couldn’t link GitHub. Try again or sign in with Google separately.");
            if (googleUser && auth.currentUser === googleUser) await endLinkAttempt();
            else setLinking(false);
        } finally {
            setPending(null);
            setBusy("");
        }
    }

    let content;
    if (needsSignOut) {
        content = <Button className="auth-primary" onClick={endLinkAttempt}>Sign out</Button>;
    } else if (pending) {
        content = <LinkAccount email={pending.email} busy={busy} onLink={linkGitHub} onCancel={() => setPending(null)} />;
    } else {
        content = <ProviderButtons busy={busy} onSignIn={signIn} />;
    }

    return (
        <>
            {content}
            {(error || sessionError) && (
                <p role="alert">
                    {error || "Couldn’t restore your session. Please try signing in again."}
                </p>
            )}
        </>
    );
}

export default function Login({ user, sessionError, setLinking }) {
    const present = useIsPresent();
    const [reducedMotion] = useMediaQuery("(prefers-reduced-motion: reduce)", { ssr: false });

    return (
        <motion.div
            className={present ? "login-screen" : "login-screen login-exit"}
            inert={!present}
            exit={{ opacity: reducedMotion ? 0 : [1, 1, 0] }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.32, times: [0, 0.5, 1] }}
        >
            <Head>
                <title>Login to Comms</title>
            </Head>
            <div className="area" aria-hidden="true">
                <ul className="circles">
                    {Array.from({ length: 9 }, (_, i) => (
                        <li key={i}>
                            {i === 3 && <MessageSquareMore />}
                            {i === 8 && <CheckCheck />}
                        </li>
                    ))}
                </ul>
            </div>
            <Center minH="100dvh" px={4} bgColor="transparent" position="relative">
                <Flex flexDirection="column" align="center" position="relative" maxW="full">
                    <Text className="headerText">
                        Comms
                        <svg viewBox="0 0 160 26" aria-hidden="true">
                            <path pathLength="1" d="M144 3 C158 1 161 12 140 13 C97 14 45 9 4 23" />
                        </svg>
                    </Text>
                    <Stack className="auth-card" align="center" bgColor="#1E293B" color="white"
                        p={{ base: 8, sm: 20 }} gap={5} mb={10} boxShadow="xl" rounded="xl"
                        textAlign="center" maxW="full">
                        {user
                            ? <VerifyEmail key={user.uid} user={user} />
                            : <SignIn sessionError={sessionError} setLinking={setLinking} />}
                    </Stack>
                </Flex>
                <Flex as="footer" position="absolute" bottom="calc(env(safe-area-inset-bottom) + 1rem)"
                    left={0} right={0} justify="center" align="center" gap={1.5}
                    color="#1E293B" fontSize="sm" aria-label="Made with a lightning bolt by Maaz">
                    <Text>Made with</Text>
                    <Zap size={15} fill="currentColor" aria-hidden="true" />
                    <Text as="span">by</Text>
                    <a className="login-credit-link" href="https://github.com/Maaz-Code"
                        target="_blank" rel="noopener noreferrer">Maaz</a>
                </Flex>
            </Center>
        </motion.div>
    );
}
