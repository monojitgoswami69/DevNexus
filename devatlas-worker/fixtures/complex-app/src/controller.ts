import { getUserProfile } from "./user-service";

export class UserController {
  async get(req: { headers: Record<string, string>; params: { id: string } }) {
    return getUserProfile(req.headers.authorization ?? "", req.params.id);
  }
}
