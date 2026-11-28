import type { Stage2Input, Stage2Output } from "./classify/types";
import type { Stage1Output } from "@/lib/pipeline/stage1-ast";
import { prepareClassifier } from "./classify/context";
import { classifyDeclarations } from "./classify/declarations";
import { classifyEndpoints } from "./classify/endpoints";
import { classifyTables } from "./classify/tables";
import { classifyCalls } from "./classify/calls";
import { classifyDependencies } from "./classify/dependencies";
import { classifyStructure } from "./classify/structure";
import { classifyJobs } from "./classify/jobs";
import { classifyKnowledge } from "./classify/knowledge";
import { classifyPlatform } from "./classify/platform";
import { classifyAuthors } from "./classify/authors";
import { classifySubsystems } from "./classify/subsystems";
import { finishGraph } from "./classify/finish";

export type { Stage2Input, Stage2Output } from './classify/types';

export function runStage2(stage1: Stage1Output, input: Stage2Input): Stage2Output {
  const ctx = prepareClassifier(stage1, input);
  classifyDeclarations(ctx);
  classifyEndpoints(ctx);
  classifyTables(ctx);
  classifyCalls(ctx);
  classifyDependencies(ctx);
  classifyStructure(ctx);
  classifyJobs(ctx);
  classifyKnowledge(ctx);
  classifyPlatform(ctx);
  classifyAuthors(ctx);
  classifySubsystems(ctx);
  return finishGraph(ctx);
}
