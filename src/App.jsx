import { React, useEffect, useRef, useState } from "react";
import "./App.css";
import LoginForm from "./components/LoginForm";
import Header from "./components/Header";
import Navigation from "./components/Navigation";
import PredictionView from "./components/PredictionView";
import TrainModelView from "./components/TrainModelView";
import DateHistoryView from "./components/DateHistoryView";
import WelcomeInfo from "./components/WelcomeInfo";
import AddCycleDateView from "./components/AddCycleDateView";
import { API_BASE_URL } from "./utils/constants";
import {
  apiFetch,
  clearApiSessionHint,
  hasApiSessionHint,
  setApiAuthToken,
} from "./utils/api";
import { encryptCredentialPayload } from "./utils/passwordEncryption";

function App() {
  const [username, setUsername] = useState("");
  const [authLoading, setAuthLoading] = useState(hasApiSessionHint);
  const authRestoreStarted = useRef(false);
  const [loginUser, setLoginUser] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [loginError, setLoginError] = useState("");
  const [view, setView] = useState("main");
  const [loading, setLoading] = useState(false);
  // Sign up state
  const [signupLoading, setSignupLoading] = useState(false);
  const [signupError, setSignupError] = useState("");
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    localStorage.removeItem("cycleSenseToken");
    localStorage.removeItem("cycleSenseUser");
    localStorage.removeItem("cycleSenseWelcomeShown");

    if (authRestoreStarted.current) return;
    authRestoreStarted.current = true;

    if (!hasApiSessionHint()) {
      setAuthLoading(false);
      return;
    }

    apiFetch(`${API_BASE_URL}/auth/me`)
      .then((data) => {
        setUsername(data.username);
        setShowWelcome(true);
      })
      .catch((error) => {
        if (error.status === 401) clearApiSessionHint();
      })
      .finally(() => setAuthLoading(false));
  }, []);

  // Login logic
  const handleLogin = async (e, encrypted) => {
    e.preventDefault();
    setLoginError("");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/login`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUser, encrypted }),
      });
      const data = await res.json();
      setLoading(false);
      if (!res.ok) {
        setLoginError(data.detail || "Invalid username or password");
        return;
      }
      setApiAuthToken(data.access_token);
      setUsername(data.username);
      setLoginUser("");
      setLoginPass("");
      setLoginError("");
      setShowWelcome(true);
    } catch {
      setLoading(false);
      setLoginError("Login failed. Please try again.");
    }
  };

  // Signup logic
  const handleSignup = async (
    user,
    pass,
    customError,
    securityQuestion,
    securityAnswer
  ) => {
    setSignupError("");
    if (customError) {
      setSignupError(customError);
      return;
    }
    setSignupLoading(true);
    try {
      const encrypted = await encryptCredentialPayload({
        password: pass,
        securityAnswer,
      });
      const res = await fetch(`${API_BASE_URL}/register`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: user,
          securityQuestion,
          encrypted: encrypted.payload,
        }),
      });
      const data = await res.json();
      setSignupLoading(false);
      if (!res.ok) {
        setSignupError(data.detail || "Sign up failed");
        return;
      }
      // Auto-login after signup
      setApiAuthToken(data.access_token);
      setUsername(data.username);
      setLoginUser("");
      setLoginPass("");
      setLoginError("");
      setSignupError("");
      setShowWelcome(true);
    } catch {
      setSignupLoading(false);
      setSignupError("Sign up failed. Please try again.");
    }
  };

  // Logout logic
  const handleLogout = () => {
    setApiAuthToken("");
    clearApiSessionHint();
    if (API_BASE_URL.startsWith("/")) {
      fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        credentials: "same-origin",
      }).catch(() => {});
    }
    setUsername("");
    setShowWelcome(false);
  };

  if (authLoading) return null;

  if (!username) {
    return (
      <LoginForm
        loginUser={loginUser}
        setLoginUser={setLoginUser}
        loginPass={loginPass}
        setLoginPass={setLoginPass}
        loginError={loginError}
        onLogin={handleLogin}
        loading={loading}
        onSignup={handleSignup}
        signupError={signupError}
        signupLoading={signupLoading}
      />
    );
  }

  // Show welcome info tile only once per login, hide on any navigation
  const handleNav = (v) => {
    if (showWelcome) {
      setShowWelcome(false);
    }
    setView(v);
  };

  return (
    <div className="container menstrual-theme">
      <Header onLogout={handleLogout} />
      {!showWelcome && <Navigation view={view} setView={handleNav} />}
      {showWelcome ? (
        <WelcomeInfo
          username={username}
          onClose={() => {
            setShowWelcome(false);
          }}
        />
      ) : (
        <>
          {view === "main" && <PredictionView username={username} />}
          {view === "addcycle" && <AddCycleDateView username={username} />}
          {view === "train" && <TrainModelView />}
          {view === "history" && <DateHistoryView username={username} />}
        </>
      )}
    </div>
  );
}

export default App;
