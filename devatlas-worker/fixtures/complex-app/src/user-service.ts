import { validateToken } from "./auth";
import { createUser, getUser } from "./db";

export async function getUserProfile(token: string, id: string) {
  validateToken(token);
  return getUser(id);
}

export async function registerUser(token: string, email: string) {
  validateToken(token);
  return createUser(email);
}
