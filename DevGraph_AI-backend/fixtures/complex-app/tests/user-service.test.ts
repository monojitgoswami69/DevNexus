import { getUserProfile } from "../src/user-service";

export async function userServiceTest() {
  await getUserProfile("token", "user-1");
}
