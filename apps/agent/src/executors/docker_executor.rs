use crate::types::{TaskSpec, ExecutionResult};
use anyhow::Result;

#[derive(Default)]
pub struct DockerExecutor;

impl DockerExecutor {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute(&self, spec: &TaskSpec) -> Result<ExecutionResult> {
        Ok(ExecutionResult {
            task_id: spec.task_id.clone(),
            status: "failed".to_string(),
            exit_code: 1,
            stdout: String::new(),
            stderr: "Docker execution not implemented in Rust agent".to_string(),
            duration_ms: 0,
            error: Some("Docker execution not implemented in Rust agent".to_string()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::TaskRuntime;

    #[tokio::test]
    async fn execute_returns_failed_not_implemented() {
        let executor = DockerExecutor::new();
        let spec = TaskSpec {
            task_id: "task-docker-1".to_string(),
            runtime: TaskRuntime::Docker,
            image: "alpine:3.19".to_string(),
            wasm_artifact_id: None,
            input: serde_json::json!({}),
            memory_limit_mb: 128,
            cpu_fuel: None,
            timeout_seconds: 30,
            trace_id: None,
            span_id: None,
        };

        let result = executor.execute(&spec).await.expect("execute should return Ok(ExecutionResult)");
        assert_eq!(result.task_id, "task-docker-1");
        assert_eq!(result.status, "failed");
        assert_ne!(result.exit_code, 0);
        assert_eq!(
            result.error.as_deref(),
            Some("Docker execution not implemented in Rust agent")
        );
    }
}
