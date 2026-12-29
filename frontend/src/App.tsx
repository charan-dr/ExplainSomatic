import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { MotionConfig, AnimatePresence } from 'framer-motion';
import { ThemeProvider } from './components/MotionPrimitives';
import { MainLayout } from './layouts/MainLayout';
import { Dashboard } from './pages/Dashboard';
import { NewAnalysis } from './pages/NewAnalysis';
import { AnalysisHistory } from './pages/AnalysisHistory';
import { VariantResults } from './pages/VariantResults';
import { VariantDetail } from './pages/VariantDetail';
import { Reports } from './pages/Reports';
import { CheckpointStatus } from './pages/CheckpointStatus';

const AnimatedRoutes: React.FC = () => {
  const location = useLocation();
  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="analysis/new" element={<NewAnalysis />} />
          <Route path="results" element={<VariantResults />} />
          <Route path="variants/:id" element={<VariantDetail />} />
          <Route path="reports" element={<Reports />} />
          <Route path="history" element={<AnalysisHistory />} />
          <Route path="models" element={<CheckpointStatus />} />

          {/* Clean redirects from legacy routes */}
          <Route path="explainability" element={<Navigate to="/results?tab=explainability" replace />} />
          <Route path="annotation" element={<Navigate to="/results?tab=annotation" replace />} />
          <Route path="objective2" element={<Navigate to="/results?tab=population" replace />} />
          <Route path="dataset" element={<Navigate to="/models" replace />} />
          <Route path="settings" element={<Navigate to="/models" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AnimatePresence>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <BrowserRouter>
          <AnimatedRoutes />
        </BrowserRouter>
      </MotionConfig>
    </ThemeProvider>
  );
};

export default App;
