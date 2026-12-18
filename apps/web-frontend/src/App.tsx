import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RequireAuth } from './auth/AuthContext';
import { HomePage } from './pages/HomePage';
import { RegisterPage } from './pages/RegisterPage';
import { LoginPage } from './pages/LoginPage';
import { FindCarePage } from './pages/FindCarePage';
import { IdCardPage } from './pages/IdCardPage';
import { WellnessPage } from './pages/WellnessPage';
import { ProfilePage } from './pages/ProfilePage';
import { NotFoundPage } from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="find-care" element={<Navigate to="/find-care/medical" replace />} />
        <Route path="find-care/:type" element={<FindCarePage />} />
        <Route
          path="id-card"
          element={
            <RequireAuth>
              <IdCardPage />
            </RequireAuth>
          }
        />
        <Route
          path="wellness"
          element={
            <RequireAuth>
              <WellnessPage />
            </RequireAuth>
          }
        />
        <Route
          path="me"
          element={
            <RequireAuth>
              <ProfilePage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
