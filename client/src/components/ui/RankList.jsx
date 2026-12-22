import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
    DndContext, DragOverlay, closestCenter, defaultDropAnimationSideEffects,
    PointerSensor, TouchSensor, KeyboardSensor, useSensors, useSensor,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const DROP_MS = 200;
const TILT = 'rotate(3deg) scale(1.03)';

const hideOriginal = defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } });

const DROP_ANIMATION = {
    duration: DROP_MS,
    easing: 'ease-out',
    sideEffects: (args) => {
        // Straighten a tilted card while it glides into its slot
        args.dragOverlay.node.querySelector('[data-drag-overlay]')?.animate(
            { transform: 'none' },
            { duration: DROP_MS, easing: 'ease-out', fill: 'forwards' }
        );
        return hideOriginal(args);
    },
};

function CardFace({ text, rank, lifted = false, tilt = false }) {
    return (
        <div
            data-drag-overlay={lifted ? '' : undefined}
            style={{
                boxShadow: lifted ? 'var(--shadow-chunky-drag)' : 'var(--shadow-chunky)',
                transform: tilt ? TILT : undefined,
            }}
            className={`flex items-center gap-3 bg-card border-3 rounded-2xl px-4 py-2.5 select-none
                ${lifted ? 'border-brand-dark cursor-grabbing' : 'border-charcoal'}`}
        >
            <span className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full bg-brand text-charcoal font-display text-lg">
                {rank}
            </span>
            <span className="text-charcoal font-medium text-base">{text}</span>
            <span className="ml-auto text-charcoal/65">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                    <circle cx="7" cy="5" r="1.5" />
                    <circle cx="13" cy="5" r="1.5" />
                    <circle cx="7" cy="10" r="1.5" />
                    <circle cx="13" cy="10" r="1.5" />
                    <circle cx="7" cy="15" r="1.5" />
                    <circle cx="13" cy="15" r="1.5" />
                </svg>
            </span>
        </div>
    );
}

function SortableCard({ id, text, rank }) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

    return (
        <div
            ref={setNodeRef}
            style={{
                // Translate, not Transform: Transform also stretches cards of different heights.
                transform: CSS.Translate.toString(transform),
                // Use dnd-kit's own transition. It turns off on release, so cards don't jump.
                transition,
                // The overlay below shows the card while it is dragged
                opacity: isDragging ? 0 : undefined,
            }}
            {...attributes}
            {...listeners}
            className="rounded-2xl cursor-grab touch-none"
        >
            <CardFace text={text} rank={rank} />
        </div>
    );
}

// The draggable card list used for ranking and guessing.
// items: card ids in order. renderText: id -> what the card says. onReorder: called with the new order.
export default function RankList({ items, renderText, onReorder, tilt = false }) {
    const [activeId, setActiveId] = useState(null);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    const handleDragEnd = ({ active, over }) => {
        setActiveId(null);
        if (over && active.id !== over.id) {
            onReorder(arrayMove(items, items.indexOf(active.id), items.indexOf(over.id)));
        }
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={({ active }) => setActiveId(active.id)}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setActiveId(null)}
        >
            <SortableContext items={items} strategy={verticalListSortingStrategy}>
                <div className="space-y-3 short:space-y-2.5">
                    {items.map((id, index) => (
                        <SortableCard key={id} id={id} text={renderText(id)} rank={index + 1} />
                    ))}
                </div>
            </SortableContext>
            {createPortal(
                <DragOverlay dropAnimation={DROP_ANIMATION}>
                    {activeId && (
                        // Untilted wrapper, so dnd-kit measures the card's real size
                        <div>
                            <CardFace text={renderText(activeId)} rank={items.indexOf(activeId) + 1} lifted tilt={tilt} />
                        </div>
                    )}
                </DragOverlay>,
                document.body
            )}
        </DndContext>
    );
}
