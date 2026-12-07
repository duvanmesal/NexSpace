using NexSpace.Domain;

namespace NexSpace.Application;

public interface IContainerRepository
{
    IReadOnlyList<NexContainer> GetAll();
    NexContainer? Get(Guid id);
    NexContainer Create(NexContainer container);
    NexContainer Update(NexContainer container);
    bool Delete(Guid id);
    ContainerItemReference AddReference(Guid containerId, ContainerItemKind kind, string target, string displayName);
    bool RemoveReference(Guid containerId, Guid itemId);
    ContainerItemReference UpdateReference(Guid containerId, ContainerItemReference item);
    /// <summary>
    /// 0.3.0-beta.2 · Points one container's reference at another target (locate a moved original, or use a copy
    /// imported into NexSpace). Only this container changes: the label, order and date added are kept, and other
    /// containers that share the old target keep it. Never touches files.
    /// </summary>
    ContainerItemReference RetargetReference(Guid containerId, Guid itemId, ContainerItemKind kind, string target);
    bool MoveReference(Guid containerId, Guid itemId, int offset);
    /// <summary>Rewrites the order of a container's references in one transaction. Unknown ids are ignored; omitted ids keep their relative order at the end.</summary>
    bool ReorderReferences(Guid containerId, IReadOnlyList<Guid> orderedIds);
}

public sealed record ServiceResult<T>(bool Succeeded, string Code, string Message, T? Value = default)
{
    public static ServiceResult<T> Success(T value, string message = "Listo.") => new(true, "ok", message, value);
    public static ServiceResult<T> Failure(string code, string message) => new(false, code, message);
}

public sealed record ResourceStatus(bool Exists, bool IsSystemResource, string Code, string Message);

public interface IContainerItemPlatformService
{
    ResourceStatus Inspect(ContainerItemReference item);
    OperationResult Open(ContainerItemReference item);
}
