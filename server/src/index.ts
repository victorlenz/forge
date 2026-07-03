import { buildApp } from "./api/server";
import { ClaudeCliChatProvider } from "./chat/ClaudeCliChatProvider";
import { ClaudeCodeEngine } from "./codegen/ClaudeCodeEngine";
import { loadConfig } from "./config";
import { GenerationJobService } from "./jobs/GenerationJobService";
import { JobStore } from "./jobs/JobStore";
import { GenerateOrchestrator } from "./orchestrator/GenerateOrchestrator";
import { EndpointRegistry } from "./proxy/EndpointRegistry";
import { ProxyService } from "./proxy/ProxyService";
import { ClaudeCliSpecSynthesizer } from "./spec/ClaudeCliSpecSynthesizer";
import { SpecService } from "./spec/SpecService";
import { SchemaSet } from "./validation/SchemaSet";
import { ValidatorPipeline } from "./validation/ValidatorPipeline";
import { CallBlockerBudgetValidator } from "./validation/validators/CallBlockerBudgetValidator";
import { ForbiddenApiValidator } from "./validation/validators/ForbiddenApiValidator";
import { HeadlessRunValidator } from "./validation/validators/HeadlessRunValidator";
import { ManifestValidator } from "./validation/validators/ManifestValidator";
import { RemoteResourceValidator } from "./validation/validators/RemoteResourceValidator";
import { SizeValidator } from "./validation/validators/SizeValidator";
import { StructureValidator } from "./validation/validators/StructureValidator";
import { TypeBConfigValidator } from "./validation/validators/TypeBConfigValidator";
import { WorkspaceManager } from "./workspace/WorkspaceManager";

/**
 * Composition root: build config, wire the object graph, start the server. All construction
 * lives here so the modules themselves receive their dependencies and stay testable.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const schemas = SchemaSet.load(config.contractDir);

  // Generation pipeline: validators ordered cheap → expensive, fail-fast.
  const pipeline = new ValidatorPipeline([
    new StructureValidator(),
    new SizeValidator(),
    new ManifestValidator(schemas),
    new ForbiddenApiValidator(),
    new RemoteResourceValidator(),
    new TypeBConfigValidator(schemas),
    new CallBlockerBudgetValidator(),
    new HeadlessRunValidator(),
  ]);

  const orchestrator = new GenerateOrchestrator({
    workspaces: new WorkspaceManager(config.contractDir, config.workspaceRoot),
    engine: new ClaudeCodeEngine(config.codegen),
    pipeline,
    bridgeApiVersion: config.bridgeApiVersion,
    maxRepairAttempts: config.maxRepairAttempts,
  });

  const jobStore = await JobStore.open(config.jobsRoot, config.jobTtlMs);
  const jobs = new GenerationJobService(jobStore, orchestrator, (message) => console.log(message));

  const registry = EndpointRegistry.load(config.bindingsFile, schemas);
  const proxyService = new ProxyService(registry, (ref) => process.env[ref]);

  const specService = new SpecService(
    new ClaudeCliSpecSynthesizer(config.chat),
    schemas,
    config.maxRepairAttempts,
    (message) => console.log(message),
  );

  const app = buildApp({
    deviceSecret: config.deviceSecret,
    chatProvider: new ClaudeCliChatProvider(config.chat),
    specService,
    jobs,
    proxyService,
    schemas,
  });

  app.listen(config.port, () => {
    console.log(`forge-server listening on :${config.port}`);
  });
}

main().catch((e) => {
  console.error("forge-server failed to start:", e);
  process.exit(1);
});
