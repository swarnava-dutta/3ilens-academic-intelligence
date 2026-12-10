import axios from "axios";
import { API_BASE_URL } from "./api";
import type {
  BranchInput, BranchOut, BranchPatchInput, InterventionPatchInput, InterventionRecord,
  StaffInput, StaffOut, StaffPatchInput,
} from "./types";

export { updateBatch } from "./api";

const api = axios.create({ baseURL: API_BASE_URL, timeout: 30_000 });

export async function getBranches(institutionId?: number | null): Promise<BranchOut[]> {
  return (await api.get<BranchOut[]>("/api/branches", { params: { institution_id: institutionId } })).data;
}

export async function createBranch(input: BranchInput, institutionId?: number | null): Promise<BranchOut> {
  return (await api.post<BranchOut>("/api/branches", input, { params: { institution_id: institutionId } })).data;
}

export async function updateBranch(id: number, input: BranchPatchInput, institutionId?: number | null): Promise<BranchOut> {
  return (await api.patch<BranchOut>(`/api/branches/${id}`, input, { params: { institution_id: institutionId } })).data;
}

export async function getStaff(branchId?: number | null, institutionId?: number | null): Promise<StaffOut[]> {
  return (await api.get<StaffOut[]>("/api/staff", {
    params: { branch_id: branchId, institution_id: institutionId },
  })).data;
}

export async function createStaff(input: StaffInput, institutionId?: number | null): Promise<StaffOut> {
  return (await api.post<StaffOut>("/api/staff", input, { params: { institution_id: institutionId } })).data;
}

export async function updateStaff(id: number, input: StaffPatchInput, institutionId?: number | null): Promise<StaffOut> {
  return (await api.patch<StaffOut>(`/api/staff/${id}`, input, { params: { institution_id: institutionId } })).data;
}

export async function updateIntervention(id: number, input: InterventionPatchInput): Promise<InterventionRecord> {
  return (await api.patch<InterventionRecord>(`/api/interventions/${id}`, input)).data;
}
