import { useAuth } from "@/auth/AuthContext";
import LoginPage from "@/pages/LoginPage";
import ChatPage from "@/pages/ChatPage";

export default function App() {
  const { user } = useAuth();
  return user ? <ChatPage /> : <LoginPage />;
}
