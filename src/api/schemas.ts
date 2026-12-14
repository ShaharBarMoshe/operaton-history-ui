/**
 * zod schemas for the engine responses the dashboard reads (P5.5). Parsed at the API boundary.
 * Fields the dashboard does not use are stripped; nullable fields follow the Camunda 7 REST docs.
 */
import { z } from 'zod';

const str = z.string();
const optStr = z.string().nullish();
const optNum = z.number().nullish();
const optBool = z.boolean().nullish();

export const countSchema = z.object({ count: z.number().int().nonnegative() });
export type CountResult = z.infer<typeof countSchema>;

export const versionSchema = z.object({ version: str });

export const processDefinitionSchema = z.object({
  id: str,
  key: str,
  name: optStr,
  version: z.number().int(),
  versionTag: optStr,
  deploymentId: optStr,
  resource: optStr,
  suspended: optBool,
  tenantId: optStr,
  historyTimeToLive: optNum,
});
export type ProcessDefinition = z.infer<typeof processDefinitionSchema>;
export const processDefinitionListSchema = z.array(processDefinitionSchema);

export const processDefinitionXmlSchema = z.object({ id: str, bpmn20Xml: str });

export const historicProcessInstanceSchema = z.object({
  id: str,
  businessKey: optStr,
  processDefinitionId: str,
  processDefinitionKey: optStr,
  processDefinitionName: optStr,
  processDefinitionVersion: optNum,
  startTime: str,
  endTime: optStr,
  removalTime: optStr,
  durationInMillis: optNum,
  startUserId: optStr,
  startActivityId: optStr,
  endActivityId: optStr,
  deleteReason: optStr,
  superProcessInstanceId: optStr,
  rootProcessInstanceId: optStr,
  tenantId: optStr,
  state: str,
});
export type HistoricProcessInstance = z.infer<typeof historicProcessInstanceSchema>;
export const historicProcessInstanceListSchema = z.array(historicProcessInstanceSchema);

export const historicActivityInstanceSchema = z.object({
  id: str,
  parentActivityInstanceId: optStr,
  activityId: str,
  activityName: optStr,
  activityType: str,
  processDefinitionKey: optStr,
  processDefinitionId: optStr,
  processInstanceId: optStr,
  executionId: optStr,
  taskId: optStr,
  calledProcessInstanceId: optStr,
  assignee: optStr,
  startTime: str,
  endTime: optStr,
  durationInMillis: optNum,
  canceled: optBool,
  completeScope: optBool,
});
export type HistoricActivityInstance = z.infer<typeof historicActivityInstanceSchema>;
export const historicActivityInstanceListSchema = z.array(historicActivityInstanceSchema);

export const historicIncidentSchema = z.object({
  id: str,
  processDefinitionKey: optStr,
  processDefinitionId: optStr,
  processInstanceId: optStr,
  executionId: optStr,
  createTime: str,
  endTime: optStr,
  removalTime: optStr,
  incidentType: str,
  activityId: optStr,
  failedActivityId: optStr,
  causeIncidentId: optStr,
  rootCauseIncidentId: optStr,
  configuration: optStr,
  incidentMessage: optStr,
  tenantId: optStr,
  jobDefinitionId: optStr,
  open: optBool,
  deleted: optBool,
  resolved: optBool,
  annotation: optStr,
});
export type HistoricIncident = z.infer<typeof historicIncidentSchema>;
export const historicIncidentListSchema = z.array(historicIncidentSchema);

export const historicVariableInstanceSchema = z.object({
  id: str,
  name: str,
  type: optStr,
  value: z.unknown().optional(),
  valueInfo: z.record(z.string(), z.unknown()).nullish(),
  processDefinitionKey: optStr,
  processInstanceId: optStr,
  activityInstanceId: optStr,
  createTime: optStr,
  removalTime: optStr,
  state: optStr,
  errorMessage: optStr,
});
export type HistoricVariableInstance = z.infer<typeof historicVariableInstanceSchema>;
export const historicVariableInstanceListSchema = z.array(historicVariableInstanceSchema);

/** Row of /history/process-instance/report?reportType=duration. */
export const durationReportRowSchema = z.object({
  period: z.number().int(),
  periodUnit: z.enum(['MONTH', 'QUARTER']),
  maximum: z.number(),
  minimum: z.number(),
  average: z.number(),
});
export type DurationReportRow = z.infer<typeof durationReportRowSchema>;
export const durationReportSchema = z.array(durationReportRowSchema);
