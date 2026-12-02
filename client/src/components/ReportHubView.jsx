import React, { useState } from 'react';
import { Calendar, BarChart3, Printer, Coins } from 'lucide-react';
import DailyReportView from './DailyReportView';
import MonthlyReportView from './MonthlyReportView';
import GoldIssueReportView from './GoldIssueReportView';

export default function ReportHubView({
  allocations = [],
  craftsmen = [],
  designs = [],
  leaves = [],
  selectedDate,
  onNavigateTab,
  adminUser,
  goldTransactions = []
}) {
  // The monthly executive audit is for the owner only. Workshop supervisors get the daily and gold issue reports.
  const isSupervisor = adminUser?.role === 'SUPERVISOR';
  const [reportMode, setReportMode] = useState('DAILY'); // 'DAILY' | 'GOLD' | 'MONTHLY'
  const activeMode = isSupervisor && reportMode === 'MONTHLY' ? 'DAILY' : reportMode;

  const modeTabs = [
    { id: 'DAILY', label: 'Daily Shift & Gold Report (Workshop Floor)', Icon: Calendar },
    { id: 'GOLD', label: 'Gold Issue Report', Icon: Coins },
    ...(isSupervisor ? [] : [{ id: 'MONTHLY', label: 'Monthly Executive Audit Report (Boss / Owner)', Icon: BarChart3 }])
  ];

  return (
    <div className="report-hub-print-root">
      {/* Global Print Auto-Fit Styling (Forces A4 Landscape & prevents right-side column clipping) */}
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm 8mm 10mm 8mm;
          }
          html, body {
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
          .page-container,
          .report-hub-print-root,
          .report-hub-print-root > div {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
          }
          .table-luxury-wrap,
          .report-hub-print-root table {
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible !important;
            table-layout: auto !important;
            border-collapse: collapse !important;
          }
          .report-hub-print-root th,
          .report-hub-print-root td {
            font-size: 8.5pt !important;
            padding: 4px 5px !important;
            white-space: normal !important;
            word-break: break-word !important;
          }
          .report-hub-print-root tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      {/* Report Sub-Tabs Switcher */}
      <div className="no-print" style={{
        maxWidth: '1440px',
        margin: '0 auto 16px auto',
        padding: '12px 20px 0 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', background: 'rgba(15, 23, 42, 0.85)', padding: '5px', borderRadius: '12px', border: '1.5px solid rgba(212, 175, 55, 0.35)' }}>
          {modeTabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setReportMode(id)}
              style={{
                padding: '8px 18px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: '800',
                cursor: 'pointer',
                border: 'none',
                background: activeMode === id ? 'linear-gradient(135deg, rgba(212, 175, 55, 0.35) 0%, rgba(180, 130, 20, 0.2) 100%)' : 'transparent',
                color: activeMode === id ? '#fef08a' : '#94a3b8',
                boxShadow: activeMode === id ? '0 0 14px rgba(212, 175, 55, 0.3)' : 'none',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.2s ease'
              }}
            >
              <Icon size={14} color={activeMode === id ? '#fef08a' : '#94a3b8'} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="btn-gold-primary"
          style={{
            padding: '8px 16px',
            fontSize: '12px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <Printer size={14} />
          <span>Print / Save {activeMode === 'DAILY' ? 'Daily' : activeMode === 'GOLD' ? 'Gold Issue' : 'Monthly'} PDF (A4 Full Width)</span>
        </button>
      </div>

      {/* Render Selected Report View */}
      {activeMode === 'DAILY' && (
        <DailyReportView
          allocations={allocations}
          craftsmen={craftsmen}
          designs={designs}
          leaves={leaves}
          initialDate={selectedDate}
          onNavigateTab={onNavigateTab}
        />
      )}
      {activeMode === 'GOLD' && (
        <GoldIssueReportView
          allocations={allocations}
          craftsmen={craftsmen}
          goldTransactions={goldTransactions}
        />
      )}
      {activeMode === 'MONTHLY' && (
        <MonthlyReportView
          allocations={allocations}
          craftsmen={craftsmen}
          designs={designs}
          leaves={leaves}
          onNavigateTab={onNavigateTab}
        />
      )}
    </div>
  );
}
