import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import "./index.css";
import { AuthProvider } from "./auth/AuthProvider";
import { SocketProvider } from "./socket/SocketProvider";
import { GameProvider } from "./game/GameProvider";
import { ChatProvider } from "./chat/ChatProvider";
import { ThemeProvider } from "./theme/ThemeProvider";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root is missing");
}

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <SocketProvider>
          {/* Keep GameProvider inside SocketProvider, child effects run first, so the game
              listeners are attached before the socket connects and no snapshot is missed.
          */}
          <GameProvider>
            <ChatProvider>
              <BrowserRouter>
                <App />
              </BrowserRouter>
            </ChatProvider>
          </GameProvider>
        </SocketProvider>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
);
