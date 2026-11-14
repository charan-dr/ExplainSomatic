import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { Dashboard } from './pages/Dashboard';
import { NewAnalysis } from './pages/NewAnalysis';
import { AnalysisHistory } from './pages/AnalysisHistory';
import { VariantResults } from './pages/VariantResults';
import { VariantDetail } from './pages/VariantDetail';
import { Explainability } from './pages/Explainability';
import { Objective2Workspace } from './pages/Objective2Workspace';
import { Annotation } from './pages/Annotation';
import { Reports } from './pages/Reports';
import { CheckpointStatus } from './pages/CheckpointStatus';
import { DatasetInfo } from './pages/DatasetInfo';
import { Settings } from './pages/Settings';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="analysis/new" element={<NewAnalysis />} />
          <Route path="history" element={<AnalysisHistory />} />
          <Route path="results" element={<VariantResults />} />
          <Route path="variants/:id" element={<VariantDetail />} />
          <Route path="explainability" element={<Explainability />} />
          <Route path="objective2" element={<Objective2Workspace />} />
          <Route path="annotation" element={<Annotation />} />
          <Route path="reports" element={<Reports />} />
          <Route path="models" element={<CheckpointStatus />} />
          <Route path="dataset" element={<DatasetInfo />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};

export default App;
