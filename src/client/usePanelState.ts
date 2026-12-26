import * as React from 'react';
import type { IssueReportExport } from '../shared/types.ts';
import type { Page } from './Director.tsx';

/**
 * Local UI state of the studio panel that is not owned by a more specific hook:
 * navigation page, edit/review toggles, current shot, draft text, unsaved flag,
 * output-folder input and the DOM refs the editor binds to.
 */
export function usePanelState() {
  const [editOpen, setEditOpen] = React.useState(false);
  const [issuesOpen, setIssuesOpen] = React.useState(false);
  const [page, setPage] = React.useState<Page>('setup');
  const [review, setReview] = React.useState(false);
  const [scope, setScope] = React.useState<'shot' | 'scene' | 'episode' | 'all'>('shot');
  const [audit, setAudit] = React.useState('');
  const editorRef = React.useRef<HTMLDivElement>(null);
  const [shotNavigation, revealShot] = React.useReducer((n: number) => n + 1, 0);
  const [draftText, setDraftText] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [resetEdit, setResetEdit] = React.useState(0);
  const directionEl = React.useRef<HTMLTextAreaElement>(null);
  const prefixEl = React.useRef<HTMLTextAreaElement>(null);
  const sourceEl = React.useRef<HTMLTextAreaElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = React.useState(0);
  const [folderInput, setFolderInput] = React.useState('');
  const [issueReport, setIssueReport] = React.useState<IssueReportExport | null>(null);

  return {
    editOpen,
    setEditOpen,
    issuesOpen,
    setIssuesOpen,
    page,
    setPage,
    review,
    setReview,
    scope,
    setScope,
    audit,
    setAudit,
    editorRef,
    shotNavigation,
    revealShot,
    draftText,
    setDraftText,
    dirty,
    setDirty,
    resetEdit,
    setResetEdit,
    directionEl,
    prefixEl,
    sourceEl,
    panelRef,
    activeIdx,
    setActiveIdx,
    folderInput,
    setFolderInput,
    issueReport,
    setIssueReport
  };
}
