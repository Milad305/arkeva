import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProjectActions, ProjectPermissions } from '../hooks/useProjectActions';
import type { ProjectDetailDto } from '../types';
import { ProjectHeader } from './ProjectHeader';

vi.mock('@/shared/hooks/useHasAccess', () => ({
  useHasPermission: () => true,
}));

const PERMISSIONS: ProjectPermissions = {
  view: true,
  editSettings: true,
  pause: true,
  complete: true,
  archive: true,
  restore: true,
  delete: true,
  viewAmounts: true,
  viewIndices: true,
};

const ACTIONS: ProjectActions = {
  request: vi.fn(),
  run: vi.fn(),
  dialogs: null,
};

const FRESH_DRAFT_PROJECT: ProjectDetailDto = {
  id: '01a251ec-cb83-74b9-9e59-46df3542c3cc',
  code: 'PRJ-1405-001',
  name: 'ساختمان ستاره',
  clientName: 'میلاد حاجیلو',
  projectTypeId: 'residential',
  projectTypeName: 'ساختمانی',
  description: null,
  status: 'draft',
  managerUserId: '01a21cc5-6b63-7426-873a-aebb714f65b7',
  manager: { id: '01a21cc5-6b63-7426-873a-aebb714f65b7', fullName: 'میلاد حاجیلو', avatarTone: 'a1' },
  memberPreview: [{ id: '01a21cc5-6b63-7426-873a-aebb714f65b7', fullName: 'میلاد حاجیلو', avatarTone: 'a1' }],
  memberCount: 1,
  siteLat: null,
  siteLng: null,
  gpsRadiusM: 300,
  location: null,
  imageKey: null,
  imageUrl: null,
  plannedStart: '2026-12-07',
  plannedFinish: '2027-12-02',
  plannedTotalBudget: null,
  contingencyReserve: '0',
  displayCurrencyUnit: 'rial',
  baselineVersionId: null,
  currentVersionId: null,
  pvReferenceVersionId: null,
  mspLinked: false,
  activatedAt: null,
  pausedAt: null,
  completedAt: null,
  archivedAt: null,
  costsCompleteThrough: null,
  progress: null,
  atRisk: false,
  wizardIncomplete: false,
  plan: {
    baseline: null,
    current: null,
    pvReference: null,
    draft: {
      versionId: '01a251ec-cb83-74b9-9e59-46df3542c3cd',
      kind: 'baseline',
      number: 0,
      draftRevision: 0,
      changeCount: 0,
      lastSavedAt: null,
      lastSavedBy: null,
    },
  },
  counts: {
    pendingReports: 0,
    openRisks: 0,
    openHighRisks: 0,
    members: 1,
    mspPendingChanges: null,
  },
  display: {
    warningThreshold: -5,
    criticalThreshold: -15,
    showFinancialProgress: false,
  },
};

afterEach(cleanup);

describe('ProjectHeader', () => {
  it('renders freshly created draft project when plan.draft.lastSavedBy and lastSavedAt are null', () => {
    render(
      <MemoryRouter initialEntries={[`/projects/${FRESH_DRAFT_PROJECT.id}`]}>
        <ProjectHeader project={FRESH_DRAFT_PROJECT} variant="full" can={PERMISSIONS} actions={ACTIONS} />
      </MemoryRouter>,
    );

    expect(screen.getByText('ساختمان ستاره')).toBeTruthy();
    const chip = screen.getByText('مبنای کاری · هنوز اعمال نشده').closest('a');
    expect(chip?.getAttribute('title')).toBe('هنوز ذخیره‌ای ثبت نشده است');
  });
});
