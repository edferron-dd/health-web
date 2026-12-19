import { Navigate, Route } from 'react-router-dom';
// Datadog's Routes starts a RUM view named after the matched route pattern (e.g. /find-care/:type).
import { Routes } from '@datadog/browser-rum-react/react-router-v7';
import { Layout } from './components/Layout';
import { RequireAuth } from './auth/AuthContext';
import { HomePage } from './pages/HomePage';
import { RegisterPage } from './pages/RegisterPage';
import { LoginPage } from './pages/LoginPage';
import { FindCarePage } from './pages/FindCarePage';
import { IdCardPage } from './pages/IdCardPage';
import { WellnessPage } from './pages/WellnessPage';
import { ProfilePage } from './pages/ProfilePage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { EditAppointmentPage, NewAppointmentPage } from './pages/AppointmentFormPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ClaimDetailPage, ClaimsPage } from './pages/ClaimsPage';
import { NewClaimPage } from './pages/NewClaimPage';
import { RequireFlag } from './components/FeatureGate';
import { CLAIMS_FLAG } from './flags';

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
          path="appointments"
          element={
            <RequireAuth>
              <AppointmentsPage />
            </RequireAuth>
          }
        />
        <Route
          path="appointments/new"
          element={
            <RequireAuth>
              <NewAppointmentPage />
            </RequireAuth>
          }
        />
        <Route
          path="appointments/:appointmentId/edit"
          element={
            <RequireAuth>
              <EditAppointmentPage />
            </RequireAuth>
          }
        />
        {/* Claims sit behind the claims-feature Datadog flag; with it off these paths are "not found". */}
        <Route
          path="claims"
          element={
            <RequireAuth>
              <RequireFlag flag={CLAIMS_FLAG}>
                <ClaimsPage />
              </RequireFlag>
            </RequireAuth>
          }
        />
        <Route
          path="claims/new"
          element={
            <RequireAuth>
              <RequireFlag flag={CLAIMS_FLAG}>
                <NewClaimPage />
              </RequireFlag>
            </RequireAuth>
          }
        />
        <Route
          path="claims/:claimId"
          element={
            <RequireAuth>
              <RequireFlag flag={CLAIMS_FLAG}>
                <ClaimDetailPage />
              </RequireFlag>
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
