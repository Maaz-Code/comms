import { ChakraProvider, Center, ClientOnly, Spinner, defaultSystem } from "@chakra-ui/react"
import { AnimatePresence } from 'framer-motion';
import { useState } from 'react';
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
  return (
    <ChakraProvider value={defaultSystem}>
      <ClientOnly fallback={<SessionLoading />}>
        <AuthenticatedPage Component={Component} pageProps={pageProps} />
        <Toasts />
      </ClientOnly>
    </ChakraProvider>
  )
}

export default MyApp
