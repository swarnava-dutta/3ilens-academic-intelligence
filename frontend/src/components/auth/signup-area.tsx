"use client";

import { FacultyInvite } from "./faculty-invite";
import { useRole } from "./role-context";
import { SignupForm } from "./signup-form";

/**
 * What /signup shows under its role tabs: the two-step sign-up for a student or an institute owner,
 * and for faculty how their institute invites them. The form stays mounted (hidden) while the Faculty
 * tab is open, so what was typed is still there on the way back.
 */
export function SignupArea() {
  const { role } = useRole();
  const faculty = role === "faculty";
  return (
    <>
      <div hidden={faculty}>
        <SignupForm />
      </div>
      {faculty ? <FacultyInvite /> : null}
    </>
  );
}
