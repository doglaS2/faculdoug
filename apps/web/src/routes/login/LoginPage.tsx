import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useSession } from '@/lib/queries';
import { LoginBackdrop, LoginPanel } from '@/routes/landing/LoginPanel';
import { useLandingStylesheet } from '@/routes/landing/useLandingStylesheet';
import '@/routes/landing/landing.css';

/**
 * `/login`: o mesmo formulário e o mesmo painel do modal da landing, em página cheia (design.md §13.4 item 8).
 * Autenticado vai para /app, exceto com ?reauth=1, que pré-preenche a matrícula (§8.1).
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reauth = params.get('reauth') === '1';
  const { data: session, isPending } = useSession();
  useLandingStylesheet();
  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  if (session?.authenticated && !reauth) return <Navigate to="/app" replace />;
  return (
    <div data-login-page className="landing-root min-h-svh antialiased">
      <main>
        <LoginBackdrop page>
          <LoginPanel initialUsername={reauth ? (session?.username ?? '') : ''} onClose={() => void navigate('/')} />
        </LoginBackdrop>
      </main>
    </div>
  );
}
