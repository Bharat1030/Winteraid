import { useState } from 'react';
import { useAuth } from '../AuthContext';
import ManagePoints from './ManagePoints';
import ManageRequests from './ManageRequests';

export default function Manage() {
  const { hasRole } = useAuth();
  const tabs = [];
  if (hasRole('collection-manager')) tabs.push(['points', 'My collection points']);
  if (hasRole('shelter-rep')) tabs.push(['requests', 'My shelter requests']);
  const [tab, setTab] = useState(tabs[0]?.[0]);

  return (
    <>
      <h1>Manage</h1>
      <p className="muted">
        You see full addresses and contact details for your own records here. The public site shows only the general area.
      </p>
      <div className="tabs">
        {tabs.map(([id, label]) => (
          <button key={id} className="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'points' && <ManagePoints />}
      {tab === 'requests' && <ManageRequests />}
    </>
  );
}