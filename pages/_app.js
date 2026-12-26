import { ChakraProvider, Center, ClientOnly, Spinner, defaultSystem } from "@chakra-ui/react"
import { AnimatePresence } from 'framer-motion';
import { useState } from 'react';
import { useEffect } from 'react';
import Head from 'next/head';
import { useIdToken } from 'react-firebase-hooks/auth';
import { auth } from "../firebaseconfig";
import Login from "../components/Login";
import { ChatSession } from "../components/ChatSession";
import Toasts from "../utils/toasters";
import '../styles/globals.scss';

function SessionLoading() {
  return (
    <Center minH="100dvh" role="status" aria-label="Checking your session">
      <Spinner size="xl" />
    </Center>
  );
}

function AuthenticatedPage({ Component, pageProps }) {
  const [user, loading, error] = useIdToken(auth);
  // Google signs in before the pending GitHub credential can be linked.
  const [linking, setLinking] = useState(false);

  if (loading) return <SessionLoading />;
  const canOpenChats = !linking && user?.email && user.emailVerified;
  return (
    <>
      <AnimatePresence>
        {!canOpenChats && (
          <Login key="login" user={linking ? null : user} sessionError={error} setLinking={setLinking} />
        )}
      </AnimatePresence>
      {canOpenChats && (
        <ChatSession key={user.uid} user={user}>
          <Component {...pageProps} user={user} />
        </ChatSession>
      )}
    </>
  );
}

function MyApp({ Component, pageProps }) {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(error => {
        console.error('Could not register the service worker.', error);
      });
    }
  }, []);

  return (
    <ChakraProvider value={defaultSystem}>
      <Head>
        <meta name="theme-color" content="#1e293b" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" type="image/png" sizes="192x192" href="/icons/comms-mark.png" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </Head>
      <ClientOnly fallback={<SessionLoading />}>
        <AuthenticatedPage Component={Component} pageProps={pageProps} />
        <Toasts />
      </ClientOnly>
    </ChakraProvider>
  )
}

export default MyApp
