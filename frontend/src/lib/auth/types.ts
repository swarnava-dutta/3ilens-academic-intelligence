export type AuthRole = "student" | "faculty" | "admin";
export type DemoAccountId = AuthRole;

export interface AuthIdentity {
  id: string;
  role: AuthRole;
  name: string;
  email: string;
  roleLabel: string;
  institutionId: number;
  institutionLabel: string;
  batchId: number;
  batchLabel: string;
  studentKey: string | null;
  demo: boolean;
  exam: string;
  examYear: number;
  home: string;
}

export interface DemoAccount extends AuthIdentity {
  id: DemoAccountId;
  password: string;
}

export interface AuthSession extends AuthIdentity {
  issuedAt: number;
  expiresAt: number;
}

export interface AuthActionState {
  error: string | null;
  email: string;
}
