import axios from "axios";
import type { SelfReviewInput, Submission } from "./types";

export async function selfReview(id: number | string, input: SelfReviewInput): Promise<Submission> {
  return (await axios.post<Submission>(
    `/student/api/submissions/${encodeURIComponent(String(id))}/self-review`, input,
  )).data;
}
